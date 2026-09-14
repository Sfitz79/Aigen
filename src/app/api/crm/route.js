import { NextResponse } from 'next/server';
import { createLead, getLeadStats, readLeads } from '@/lib/crm';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  const leads = readLeads();
  return NextResponse.json({ ok: true, leads, stats: getLeadStats(leads) });
}

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const body = await request.json().catch(() => ({}));
    if (!body?.name || !String(body.name).trim()) {
      return NextResponse.json({ ok: false, error: 'Lead name is required.' }, { status: 400 });
    }

    const lead = createLead({
      name: body.name,
      email: body.email,
      phone: body.phone,
      source: body.source,
      budget: body.budget,
      status: body.status,
      notes: body.notes,
    });

    return NextResponse.json({ ok: true, lead }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}
