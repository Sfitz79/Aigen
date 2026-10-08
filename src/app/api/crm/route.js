import { NextResponse } from 'next/server';
import { createLead, getLeadStats, readLeads, primeCrm, flushCrm } from '@/lib/crm';
import { readParsedLeads as readCsvLeads } from '@/lib/leads';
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
  const crmStore = readLeads();

  /*
   * THE CRM PANEL SHOWED 0 LEADS WHILE 39 WERE CAPTURED. MEASURED 2026-10-08.
   *
   *   public/leads/leads.csv  ->  39 rows (20 'new', 19 'staged')
   *   .local/crm.json         ->  {"leads": []}
   *
   * Both are "the pipeline", they are populated by different jobs, and only the CRM
   * one is read here - so the CRM panel rendered an empty pipeline next to a Leads
   * panel showing 39. The same divergence already had to be worked around in
   * opsData.buildFunnel(), which reads the CSV store and falls back to this one.
   *
   * So this endpoint now does the same thing and says which store it used. It does NOT
   * copy the rows into crm.json: that would invent pipeline history (notes, quoted
   * values, contacted dates) for leads nobody has actually worked, and the store is
   * the durable one - writing to it on a GET would be a side effect, and a destructive
   * one, in a read handler.
   *
   * When both stores hold rows and they disagree, that is reported rather than
   * silently resolved in either direction.
   */
  let csvStore = [];
  let csvError = null;
  try {
    csvStore = readCsvLeads() || [];
  } catch (e) {
    csvError = String(e?.message || e).slice(0, 160);
  }

  const usingCrm = crmStore.length > 0;
  const leads = usingCrm ? crmStore : csvStore;
  const source = usingCrm ? 'crm.json' : csvStore.length ? 'leads.csv' : 'empty';

  return NextResponse.json({
    ok: true,
    leads,
    stats: getLeadStats(leads),
    // Which store answered, so a 0 is never ambiguous between "no leads" and
    // "this endpoint is reading the wrong file".
    source,
    stores: {
      crmJson: crmStore.length,
      leadsCsv: csvStore.length,
      // A live divergence is a real data-integrity problem and is surfaced, not hidden.
      diverged: crmStore.length > 0 && csvStore.length > 0 && crmStore.length !== csvStore.length,
      note:
        crmStore.length === 0
          ? 'crm.json is empty, so this panel is showing the leads.csv pipeline - the store the leads-sweep job actually writes.'
          : csvStore.length === 0
            ? 'leads.csv is empty, so this panel is showing the crm.json pipeline.'
            : `Both stores hold leads (crm.json ${crmStore.length}, leads.csv ${csvStore.length}); showing crm.json. These two stores are written by different jobs and should be reconciled.`,
      csvError,
    },
  });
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
