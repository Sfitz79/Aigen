import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/apiUtils';
import { applyRuntimeSettings, ownerMode, isCeoMode } from '@/lib/config';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * THE OWNER MODE FLAG. Its own endpoint, deliberately.
 *
 * It could have gone through /api/config, but that route writes to .env.local - the
 * file that holds the Gemini, Facebook, WhatsApp and mail credentials. A UI
 * preference does not belong in a secrets file, and the mode is a RUNTIME choice the
 * Boss flips from a settings panel, not an environment variable.
 *
 * Auth: gated. Without this anyone could flip the app into CEO mode.
 */

const VALID = new Set(['ai-ceo', 'owner']);

export async function GET(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  return NextResponse.json({ ok: true, ownerMode: ownerMode(), ceo: isCeoMode() });
}

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  const body = await request.json().catch(() => ({}));
  const requested = String(body?.ownerMode || '').trim().toLowerCase();

  if (!VALID.has(requested)) {
    return NextResponse.json(
      { ok: false, error: `ownerMode must be one of ${[...VALID].join(', ')}.` },
      { status: 400 },
    );
  }

  applyRuntimeSettings({ ownerMode: requested });

  // Read BACK rather than echoing the request. applyRuntimeSettings silently skips a
  // write that would not change the file, and a settings POST that replies
  // "ok: true, ownerMode: ai-ceo" while the store still says "owner" is exactly the
  // kind of confirmation that cannot be trusted - the Boss would be told the app is in
  // CEO mode while the workforce briefs it as if it were not.
  const now = ownerMode();
  if (now !== requested) {
    return NextResponse.json(
      {
        ok: false,
        error: `Mode did not persist: requested "${requested}", store still reports "${now}".`,
        ownerMode: now,
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, ownerMode: now, ceo: isCeoMode(), persisted: true });
}
