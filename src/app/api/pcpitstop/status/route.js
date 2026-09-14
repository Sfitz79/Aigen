import { NextResponse } from 'next/server';
import { readState, readReports, listImprovements, startBackgroundLoop } from '@/lib/pcpitstop';

export const dynamic = 'force-dynamic';

export async function GET() {
  startBackgroundLoop();
  const state = readState();
  return NextResponse.json({
    ok: true,
    state,
    reports: readReports(),
    improvements: listImprovements().slice(0, 20),
  });
}
