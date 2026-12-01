import { getBusinessSales } from '@/lib/businessSales';
import {businessDeliverySummary} from '@/lib/workforceDelivery';
import {readPublishedPosts} from '@/lib/publishedStore';
﻿import { NextResponse } from 'next/server';
import { runWorkforceTick, readWorkforceState, workforceNextRuns, workforceJobsWithMeta, isWorkforceBusy, runSingleJob, primeWorkforce, inUnattendedWindow, windowHours } from '@/lib/workforce';
import { readOutreachState } from '@/lib/outreach';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  // GET previously had no try/catch, so any throw in a state reader became an
  // opaque empty 500 that the panels could not explain. Degrade to a readable
  // payload instead: the UI shows "unavailable", never a blank crash.
  try {
    // Otherwise this reads the local file, which on Vercel is /tmp and empty
    // after a cold start - so the panels showed mode "idle", tickCount 0 and no
    // jobs even though ticks had been running. It is the only reason this
    // endpoint needs priming: it is read-only, but it reads.
    await primeWorkforce();
    const st = readWorkforceState();
    const sales = await getBusinessSales();
    const outreach = readOutreachState();
    const items = Array.isArray(outreach?.items) ? outreach.items : [];
    const stagedCount = items.filter((it) => it?.status === 'ready').length;
    const sentCount = items.filter((it) => it?.status === 'sent').length;
    return NextResponse.json({
      ok: true,
      busy: isWorkforceBusy(),
      mode: st?.mode || 'idle',
      modeReason: st?.modeReason || 'Not measured yet.',
      modeStreak: st?.modeStreak || 0,
      modeChangedAt: st?.modeChangedAt || null,
      lastTickAt: st?.lastTickAt || null,
      unattendedNow: inUnattendedWindow(),
      unattendedHours: (() => { const w = windowHours(); return String(w.startHour).padStart(2, '0') + ':00-' + String(w.endHour).padStart(2, '0') + ':00'; })(),
      tickCount: st?.tickCount || 0,
      probe: st?.probe || null,
      jobs: workforceJobsWithMeta(st || {}),
      businessDelivery: { ...businessDeliverySummary(st?.jobs||{},readPublishedPosts()), targets: sales.targets, sales },
      nextRuns: workforceNextRuns(st || {}),
      outreach: {
        ready: stagedCount,
        sent: sentCount,
        lastSendAt: outreach?.lastSendAt || null,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        available: false,
        error: String(err?.message || err).slice(0, 300),
        jobs: {},
        nextRuns: {},
        outreach: { ready: 0, sent: 0, lastSendAt: null },
      },
      { status: 200 }
    );
  }
}

export async function POST(request) {
  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const targetJob = url.searchParams.get('job') || body.job || body.jobId;

    if (targetJob) {
      const result = await runSingleJob(targetJob);
      // A job that failed or could not be saved must NOT come back as a success.
      // Returning 200 + ok:true here is what made a crashed "Run now" look like
      // nothing had happened; the panel only renders a failure when ok is false.
      if (!result.ok) {
        return NextResponse.json(
          { ...result, ok: false, error: result.error || result.persistenceError || `Job ${targetJob} failed` },
          { status: 400 },
        );
      }
      return NextResponse.json(result);
    }

    const force = url.searchParams.get('force') === '1' || body.force === true;
    const result = await runWorkforceTick({ force });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ ok: false, error: String(err?.message || err).slice(0, 300) }, { status: 500 });
  }
}
