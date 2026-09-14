import { NextResponse } from 'next/server';
import {
  readPartnerships,
  updatePartnership,
  generatePartnershipCopy,
  partnershipsSummary,
} from '@/lib/partnerships';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const st = readPartnerships();
  const summary = partnershipsSummary();
  return NextResponse.json({
    ok: true,
    summary,
    partners: st.partners,
  });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const action = body.action || 'get-copy';

  if (action === 'update') {
    if (!body.id) return NextResponse.json({ error: 'Partner id is required.' }, { status: 400 });
    const result = updatePartnership(body.id, body.patch || {});
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json(result);
  }

  if (action === 'get-copy') {
    const st = readPartnerships();
    const partner = st.partners.find((p) => p.id === body.id) || { name: body.name || 'the program', url: body.url || '', note: body.note || '' };
    const copy = await generatePartnershipCopy(partner);
    return NextResponse.json({ ok: true, copy, partnerId: partner.id || null });
  }

  return NextResponse.json({ error: 'Unknown action. Use "update" or "get-copy".' }, { status: 400 });
}