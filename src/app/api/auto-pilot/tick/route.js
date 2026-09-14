import { NextResponse } from 'next/server';
import { runAutoPilot, isAutoPilotBusy, readAutoPilotState } from '@/lib/autoPilot';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  const force = new URL(req.url).searchParams.get('force') === '1';
  if (isAutoPilotBusy()) {
    return NextResponse.json({ ok: true, busy: true, note: 'Auto-pilot already running — check paused state or try again shortly.' });
  }
  try {
    const r = await runAutoPilot({ force });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, state: readAutoPilotState() });
}