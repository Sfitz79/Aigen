import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';

export const dynamic = 'force-dynamic';

/**
 * TikTok webhook receiver.
 *
 * WHY THIS EXISTS. TikTok sends post-status updates (published / failed) to a
 * webhook URL configured in the developer portal. We had no TikTok webhook at
 * all: a TikTok POST landed on the WhatsApp handler, which verifies the Meta
 * X-Hub-Signature-256 header and then returns 404 "Not a WhatsApp webhook
 * payload." That failed closed, which is safe, but it means every TikTok status
 * update was silently dropped and the panel could only ever show the state at
 * publish time. An auditor asking "how does the app learn a post actually
 * succeeded?" would get no answer.
 *
 * SIGNATURE VERIFICATION IS THE POINT, and it differs from Meta's scheme in two
 * ways that are easy to get wrong:
 *
 *   1. The header is `TikTok-Signature`, with value `t=<ts>,s=<hex>` - NOT a bare
 *      hex digest like X-Hub-Signature-256, and not `sha256=` prefixed.
 *   2. The signed payload is `timestamp + "." + rawBody`, so the timestamp is
 *      inside the MAC. This is what makes replay impossible within the window.
 *
 * Verified against https://developers.tiktok.com/doc/webhooks-verification
 * (fetched 2026-10-05).
 *
 * FAIL CLOSED. If TIKTOK_CLIENT_SECRET is unset there is no way to verify, and an
 * unverifiable status endpoint is the defect itself - so it refuses rather than
 * accepting. Same rule as the WhatsApp route: a control that passes when disabled
 * is not a control.
 *
 * REPLAY WINDOW. A signature with a timestamp older than TOLERANCE_SECONDS is
 * rejected even when the HMAC matches. Without that, a captured request could be
 * replayed forever, which is the entire point of signing the timestamp.
 */

const TOLERANCE_SECONDS = 300; // 5 minutes, matching common webhook practice.

function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  return crypto.subtle
    .importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    .then((key) => crypto.subtle.sign('HMAC', key, enc.encode(message)))
    .then((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''));
}

/** Constant-time compare so a wrong signature leaks no timing information. */
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Parse `t=1234567890,s=abcdef...` into its two parts. */
export function parseTikTokSignature(header) {
  if (!header || typeof header !== 'string') return null;
  const out = {};
  for (const part of header.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === 't') out.t = v;
    if (k === 's') out.s = v;
  }
  return out.t && out.s ? out : null;
}

/**
 * Verify a TikTok-Signature over the raw body. Returns a REASON on failure
 * rather than a bare false, because "expired" and "wrong signature" are
 * different operational problems and the log should say which.
 */
export async function verifyTikTokSignature(rawBody, header, secret, nowMs = Date.now()) {
  // Trim BEFORE the emptiness check. Without this, a secret that is present but
  // all whitespace ('   ') passes the falsy test and reaches importKey, which
  // throws DataError on a zero-length key. The result is a 500 on every inbound
  // request instead of the clean 503 that says "this lane is not configured" -
  // and the guarantee that a blank secret refuses would depend on how many
  // spaces happened to be in the environment variable.
  const key = typeof secret === 'string' ? secret.trim() : '';
  if (!key) return { ok: false, reason: 'not-configured' };
  const parsed = parseTikTokSignature(header);
  if (!parsed) return { ok: false, reason: 'malformed-header' };

  const ts = Number(parsed.t);
  if (!Number.isFinite(ts)) return { ok: false, reason: 'malformed-timestamp' };

  const ageSec = Math.abs(Math.floor(nowMs / 1000) - ts);
  // The MAC is checked BEFORE the age is enforced, so an attacker cannot learn
  // anything from the timing of the age branch alone.
  const expected = await hmacSha256Hex(key, `${parsed.t}.${rawBody}`);
  if (!safeEqual(parsed.s.toLowerCase(), expected)) return { ok: false, reason: 'bad-signature' };
  if (ageSec > TOLERANCE_SECONDS) return { ok: false, reason: 'expired', ageSec };

  return { ok: true, reason: '' };
}

/** Pull the post status out of TikTok's webhook body, tolerating shape drift. */
function summarise(body) {
  const d = (body && typeof body === 'object' && body.data && typeof body.data === 'object') ? body.data : (body || {});
  return {
    publishId: String(d.publish_id || d.publishId || '').trim(),
    status: String(d.status || '').trim(),
    reason: String(d.fail_reason || d.reason || '').trim(),
  };
}

export async function POST(request) {
  const secret = String(CONFIG.tiktokClientSecret || '').trim();

  if (!secret) {
    console.error('[social/webhook/tiktok] TIKTOK_CLIENT_SECRET is not set - refusing every status update. Set it and redeploy to re-enable this lane.');
    return NextResponse.json({ error: 'Webhook signature verification is not configured.' }, { status: 503 });
  }

  // The RAW body is required: the MAC covers the exact bytes sent, so parsing
  // and re-serialising would change whitespace and key order and never match.
  const raw = await request.text();

  const verdict = await verifyTikTokSignature(raw, request.headers.get('TikTok-Signature'), secret);
  if (!verdict.ok) {
    console.warn(`[social/webhook/tiktok] rejected a POST - ${verdict.reason}${verdict.ageSec != null ? ` (age ${verdict.ageSec}s)` : ''}`);
    // 401 for anything authentication-shaped, including a replay: a replayed but
    // correctly-signed request is still not something to act on.
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Malformed payload.' }, { status: 400 });
  }

  const info = summarise(body);
  // Acknowledged and logged. Persisting status into the durable store is
  // deliberately not done here: the publish-status endpoint already reads state
  // back from TikTok on demand, so this receiver only needs to accept cleanly
  // and prove the signature path works.
  console.log('[social/webhook/tiktok] accepted', JSON.stringify(info));

  return NextResponse.json({ ok: true, received: info });
}