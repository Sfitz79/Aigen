import { NextResponse } from 'next/server';
import { runCitationMonitor, citationSummary, citationState } from '@/lib/citationMonitor';

export const dynamic = 'force-dynamic';
export const maxDuration = 95;

function historyError(error) {
  console.error('[citations]', error?.message);
  return NextResponse.json({ error: 'Could not read the AI visibility history. Check the app storage.' }, { status: 503 });
}

export async function GET() {
  try {
    return NextResponse.json(citationSummary());
  } catch (error) {
    return historyError(error);
  }
}

export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Send a JSON object to start a probe.' }, { status: 400 });
  }
  const engines = Array.isArray(body.engines) ? body.engines.filter(engine => typeof engine === 'string') : undefined;
  try {
    const result = await runCitationMonitor({ limit: body.limit, engines });
    return NextResponse.json({ ...result, summary: citationSummary() });
  } catch (error) {
    return historyError(error);
  }
}

export async function PUT() {
  try {
    return NextResponse.json({ state: citationState() });
  } catch (error) {
    return historyError(error);
  }
}
