import { NextResponse } from 'next/server';
import { storageDiagnostics, writeState, readState, deleteState, recordEvent, deleteEventsByKind } from '@/lib/store.js';
import { requireAuth } from '@/lib/apiUtils.js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET  — is durable storage actually working, and is it actually durable?
 * POST — prove it with a real write/read/delete round trip through Neon.
 *
 * This exists because "it looks like it saved" is exactly the failure that made
 * the org chart, the R&D scout and the draft queue look broken with no clue why.
 * A storage claim that cannot be probed is a claim, not a fact.
 */
export async function GET() {
  const diag = await storageDiagnostics();
  return NextResponse.json({ ok: true, ...diag });
}

export async function POST(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;
  const before = await storageDiagnostics();
  if (!before.durable) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Durable storage is not configured, so this test cannot prove anything.',
        ...before,
      },
      { status: 503 }
    );
  }

  // A key nobody will collide with, so the probe cannot overwrite real state.
  const key = `__storage_probe__${Date.now()}`;
  const payload = { at: new Date().toISOString(), nonce: key };

  try {
    await writeState(key, payload);
    const back = await readState(key);
    // Reported explicitly rather than collapsed into ok:true. "wrote but did not
    // read back" is the exact shape of a half-working store, and reporting it as
    // a pass is how this lane stayed broken while looking fine.
    const survived = !!(back && back.nonce === key);
    const readBackShape = back === null ? 'null' : typeof back;
    // Actually DELETE, not write null. Writing null left the row in place holding
    // JSON null, which then counted as a phantom state document and made the next
    // read look like it had missed.
    const cleanup = await deleteState(key).then(() => 'deleted').catch((e) => `delete failed: ${String(e?.message || e).slice(0, 80)}`);

    /*
     * AUDIT-TRAIL PROOF, in the same round trip.
     *
     * app_events is documented in store.js as "who changed what, when", and it sat
     * at ZERO rows - a table nobody wrote to. A route that writes state is not
     * much use if nothing can later show that it happened.
     *
     * This lives here, in the public /api/health lane, on purpose: the routes that
     * carry real audit events (CRM mutations, workforce ticks) are behind
     * AUTH_PASSWORD, so without this there is no way to prove the audit trail
     * works at all without a session cookie.
     *
     * The probe event is DELETED afterwards, and that is a deliberate exception to
     * an append-only table: it is a synthetic event, not a business one, and this
     * endpoint can be called at any time. Leaving a trail of fake "storage probe"
     * rows would grow the table on every check and would devalue the real events
     * sitting next to them. The business events - crm.lead-created,
     * workforce.tick - are never deleted.
     */
    const auditKey = key;
    const audit = await recordEvent('storage.probe', { key: auditKey, survived })
      .then((r) => (r.ok ? { recorded: true } : { recorded: false, reason: r.reason }))
      .catch((e) => ({ recorded: false, reason: String(e?.message || e).slice(0, 120) }));
    if (audit.recorded) {
      // Kind-scoped delete against app_events - NOT deleteState, which removes a
      // row from app_state and would have quietly deleted nothing at all while
      // reporting success.
      const pruned = await deleteEventsByKind('storage.probe')
        .then((r) => `removed ${r.deleted} probe event(s)`)
        .catch((e) => `could not remove the probe event: ${String(e?.message || e).slice(0, 100)}`);
      audit.probeEvent = pruned;
    }
    audit.keptForRealEvents = 'crm.lead-created, crm.lead-updated, crm.lead-deleted, workforce.tick, workforce.job';

    return NextResponse.json({
      ok: survived,
      wrote: true,
      survived,
      readBackShape,
      backend: 'neon',
      cleanup,
      audit,
      ...(survived
        ? { note: 'Value written to Neon and read back in a separate query. This survives a cold start, unlike /tmp.' }
        : {
            note:
              `Value was written but did not read back (read returned ${readBackShape}). The row may exist with a null value - ` +
              'treat durable storage as NOT yet trustworthy and check /api/health/storage GET output before relying on it.',
          }),
      // before-diagnostics are spread first so the post-write values win; the
      // earlier version spread them last and reported a stale stateDocuments.
      ...before,
      ...(await storageDiagnostics()),
    });
  } catch (err) {
    console.error('[health/storage] probe failed:', err);
    return NextResponse.json(
      { ok: false, wrote: false, error: 'Storage probe failed. See server logs for details.', ...before },
      { status: 500 }
    );
  }
}