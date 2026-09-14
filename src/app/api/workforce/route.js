import { NextResponse } from 'next/server';
import { runWorkforceTick, readWorkforceState, workforceNextRuns, workforceJobsWithMeta, isWorkforceBusy } from '@/lib/workforce';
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
  const url = new URL(request.url);
  const force = url.searchParams.get('force') === '1';
  const result = await runWorkforceTick({ force });
  return NextResponse.json(result);
}