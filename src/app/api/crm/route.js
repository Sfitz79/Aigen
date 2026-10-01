import { NextResponse } from 'next/server';
import { createLead, getLeadStats, readLeads, primeCrm, flushCrm } from '@/lib/crm';
import { recordEvent } from '@/lib/store.js';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  // Without this the pipeline reads the local file, which on Vercel is /tmp and
  // empty after a cold start - which is exactly why this endpoint used to report
  // 0 leads on the deployed app while /api/leads served thousands.
  await primeCrm();
  const leads = readLeads();
  return NextResponse.json({ ok: true, leads, stats: getLeadStats(leads) });
}

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    await primeCrm();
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

    // Awaited, not fire-and-forget: Vercel can freeze the lambda the moment the
    // response is returned and kill an in-flight write. Reported rather than
    // assumed - a lead that only reached /tmp is a lead that never existed.
    const persisted = await flushCrm();

    // The audit trail existed with zero rows: app_events is documented in
    // store.js as "who changed what, when" and nothing ever wrote to it, so the
    // claim was a claim. IDs and field NAMES only - never the lead's name, phone
    // or notes, because this table would otherwise become a second copy of the
    // PII the Boss is already trying to lock down.
    await recordEvent('crm.lead-created', { id: lead.id, source: lead.source });

    return NextResponse.json(
      {
        ok: true,
        lead,
        persisted: persisted.ok,
        ...(persisted.ok ? {} : { persistenceError: persisted.error }),
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}
