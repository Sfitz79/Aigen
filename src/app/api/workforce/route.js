import { NextResponse } from 'next/server';
import { runWorkforceTick, readWorkforceState, workforceNextRuns, workforceJobsWithMeta, isWorkforceBusy, runSingleJob } from '@/lib/workforce';
import { readOutreachState } from '@/lib/outreach';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const st = readWorkforceState();
  const outreach = readOutreachState();
  const stagedCount = (outreach.items || []).filter((it) => it.status === 'ready').length;
  const sentCount = (outreach.items || []).filter((it) => it.status === 'sent').length;
  return NextResponse.json({
    ok: true,
    busy: isWorkforceBusy(),
    mode: st.mode || 'idle',
    modeReason: st.modeReason || 'Not measured yet.',
    modeStreak: st.modeStreak || 0,
    modeChangedAt: st.modeChangedAt || null,
    lastTickAt: st.lastTickAt || null,
    tickCount: st.tickCount || 0,
    probe: st.probe || null,
    jobs: workforceJobsWithMeta(st),
    nextRuns: workforceNextRuns(st),
    outreach: {
      ready: stagedCount,
      sent: sentCount,
      lastSendAt: outreach.lastSendAt || null,
    },
  });
}

export async function POST(request) {
  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const targetJob = url.searchParams.get('job') || body.job || body.jobId;

    if (targetJob) {
      const result = await runSingleJob(targetJob);
      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error || 'Job failed' }, { status: 400 });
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