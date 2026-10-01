import { NextResponse } from 'next/server';
import { deleteLead, readLeads, updateLead, primeCrm, flushCrm } from '@/lib/crm';
import { recordEvent } from '@/lib/store.js';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function PUT(request, { params }) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const { id: leadId } = await params;
    if (!leadId) {
      return NextResponse.json({ ok: false, error: 'Lead ID is required.' }, { status: 400 });
    }

    await primeCrm();
    const body = await request.json().catch(() => ({}));
    const updated = updateLead(leadId, body);
    if (!updated) {
      return NextResponse.json({ ok: false, error: 'Lead not found.' }, { status: 404 });
    }

    const persisted = await flushCrm();
    await recordEvent('crm.lead-updated', { id: leadId, fields: Object.keys(body) });

    return NextResponse.json({ ok: true, lead: updated, persisted: persisted.ok, ...(persisted.ok ? {} : { persistenceError: persisted.error }) });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const { id: leadId } = await params;
    if (!leadId) {
      return NextResponse.json({ ok: false, error: 'Lead ID is required.' }, { status: 400 });
    }

    await primeCrm();
    const leads = readLeads();
    const exists = leads.some((lead) => lead.id === leadId);
    if (!exists) {
      return NextResponse.json({ ok: false, error: 'Lead not found.' }, { status: 404 });
    }

    deleteLead(leadId);
    const persisted = await flushCrm();
    await recordEvent('crm.lead-deleted', { id: leadId });
    return NextResponse.json({ ok: true, deleted: leadId, persisted: persisted.ok, ...(persisted.ok ? {} : { persistenceError: persisted.error }) });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}
