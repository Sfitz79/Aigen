import { NextResponse } from 'next/server';
import { runCitationMonitor, citationSummary, citationState } from '@/lib/citationMonitor';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(citationSummary());
}

export async function POST(request) {
  let force = false;
  let limit;
  try {
    const body = await request.json().catch(() => ({}));
    force = !!body.force;
    limit = body.limit ? Number(body.limit) : undefined;
  } catch {}
  const result = await runCitationMonitor({ force, limit });
  return NextResponse.json({ ...result, summary: citationSummary() }, { status: result.status === 'ok' ? 200 : 200 });
}

export async function PUT() {
  return NextResponse.json({ state: citationState() });
}