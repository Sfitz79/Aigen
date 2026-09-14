import { NextResponse } from 'next/server';
import { readLeads, parseLeadRow, updateLead, scoreLead, leadsSummary } from '@/lib/leads';

export const dynamic = 'force-dynamic';

export async function GET() {
  const leads = readLeads().leads.map((line, row) => {
    const l = parseLeadRow(line);
    const scored = l.score == null ? scoreLead(l) : { score: l.score };
    return { ...l, row, score: scored.score, scoreTags: scored.tags };
  });
  return NextResponse.json({ leads, summary: leadsSummary() });
}

export async function PATCH(request) {
  const body = await request.json().catch(() => ({}));
  const row = Number(body.row);
  if (!Number.isInteger(row)) return NextResponse.json({ error: 'Lead row index is required.' }, { status: 400 });
  const patch = {};
  if (body.status !== undefined) patch.status = String(body.status);
  if (body.phone !== undefined) patch.phone = String(body.phone);
  if (body.followup !== undefined) patch.followup = body.followup ? String(body.followup) : '';
  if (body.score !== undefined) patch.score = Number(body.score);
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  const res = updateLead(row, patch);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 404 });
  const leads = readLeads().leads.map((line, idx) => parseLeadRow(line)).map((l, idx) => ({ ...l, row: idx }));
  return NextResponse.json({ ok: true, leads, summary: leadsSummary() });
}
