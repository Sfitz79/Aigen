import { NextResponse } from 'next/server';
import { readLeads, appendLead } from '@/lib/leads';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { leads, count } = readLeads();
  return NextResponse.json({ leads, count });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const lead = body.lead || body;
  const result = appendLead(lead);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, added: result.added, junk: result.junk || false, count: result.count, csvUrl: '/leads/leads.csv' });
}
