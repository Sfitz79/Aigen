import { NextResponse } from 'next/server';
import { storageDiagnostics, writeState, readState, deleteState } from '@/lib/store.js';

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

export async function POST() {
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
    return NextResponse.json({
      ok: survived,
      wrote: true,
      survived,
      readBackShape,
      backend: 'neon',
      cleanup,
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
    return NextResponse.json(
      { ok: false, wrote: false, error: String(err?.message || err).slice(0, 300), ...before },
      { status: 500 }
    );
  }
}