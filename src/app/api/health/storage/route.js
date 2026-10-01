import { NextResponse } from 'next/server';
import { storageDiagnostics, writeState, readState } from '@/lib/store.js';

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
    const survived = back && back.nonce === key;
    // Clean up so repeated probes do not accumulate rows.
    await writeState(key, null).catch(() => {});
    return NextResponse.json({
      ok: survived,
      wrote: true,
      readBack: survived,
      backend: 'neon',
      note: survived
        ? 'Value written to Neon and read back in a separate query. This survives a cold start, unlike /tmp.'
        : 'Value was written but did not read back - the store is not behaving durably.',
      ...before,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, wrote: false, error: String(err?.message || err).slice(0, 300), ...before },
      { status: 500 }
    );
  }
}