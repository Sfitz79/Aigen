import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { appendLead } from '@/lib/leads';
import { autoReplyWhatsApp, primeOutreach, flushOutreach } from '@/lib/outreach';
import { primeComplaints, captureComplaints, flushComplaints } from '@/lib/complaintAlerts';

export const dynamic = 'force-dynamic';

/**
 * WhatsApp inbound webhook.
 *
 * WHY THE POST IS SIGNATURE-VERIFIED NOW (measured 2026-10-01)
 *
 * This route is in the proxy allowlist, correctly: Meta cannot hold a session
 * cookie. But allowlisted used to mean UNVERIFIED, and this POST then accepted
 * any JSON anyone posted. The consequences were not theoretical:
 *
 *   1. appendLead() would file fabricated leads into the CRM pipeline.
 *   2. autoReplyWhatsApp() would send a REAL outbound WhatsApp message from the
 *      Boss's business number to an arbitrary phone number in the payload.
 *
 * (2) is the serious one. It is an unauthenticated outbound-message trigger on a
 * live brand: anyone who guessed the URL could use the Boss's number to message
 * anyone, which is spam, and is exactly the sort of thing that costs the 100%
 * 5-star reputation the brand depends on.
 *
 * FAIL CLOSED, ALWAYS. If the app secret is not configured there is no way to
 * verify anything, and an unverifiable endpoint that can send customer messages
 * is the defect itself - so it refuses. It does not fall back to accepting. That
 * ordering matters: the tempting version logs a warning and returns
 * `NextResponse.next()`, which is a control that passes when disabled.
 *
 * The GET keeps verifying hub.verify_token: that is Meta's one-time subscription
 * handshake and is a different control from the per-message signature. Checking
 * one and assuming the other is precisely how this route looked protected for as
 * long as it was not - so each handler verifies its own thing.
 */
function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  return crypto.subtle
    .importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    .then((key) => crypto.subtle.sign('HMAC', key, enc.encode(message)))
    .then((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''));
}

/** Constant-time compare, so a wrong signature leaks no timing information. */
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function signatureIsValid(rawBody, header, secret) {
  // An empty secret fails HERE, not three lines up at the caller's guard.
  // crypto.subtle.importKey throws DataError on a zero-length key, so without
  // this the guarantee that a missing secret refuses to process anything would
  // depend entirely on statement order in the handler: reorder those two lines
  // and the route would start throwing an unhandled 500 instead of a clean 503.
  // The property belongs to the function that makes it.
  if (!secret) return false;
  if (!header) return false;
  const supplied = String(header).trim().replace(/^sha256=/i, '');
  const expected = await hmacSha256Hex(secret, rawBody);
  return safeEqual(supplied.toLowerCase(), expected);
}

function parsePayload(body) {
  const out = [];
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change.value || {};
      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const msg of messages) {
        out.push({
          from: msg.from || '',
          timestamp: msg.timestamp || String(Date.now()),
          type: msg.type || 'text',
          text: msg.text?.body || msg.caption || '',
          profileName: value.contacts?.[0]?.profile?.name || '',
          caption: msg.image?.caption || msg.video?.caption || '',
        });
      }
    }
  }
  return out;
}

export async function GET(request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');

  if (mode === 'subscribe' && token === CONFIG.waVerifyToken && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return new NextResponse('Verification failed', { status: 403 });
}

export async function POST(request) {
  // The RAW body is required: the signature is computed over the exact bytes Meta
  // sent, so re-serialising the parsed JSON would change whitespace/key order and
  // the digest would never match. Read it as text, verify, and only then parse.
  const raw = await request.text();
  const secret = String(CONFIG.facebookAppSecret || '').trim();

  if (!secret) {
    // Fail closed. Refusing is the only safe answer when verification is impossible.
    console.error('[social/webhook] FB_APP_SECRET is not set - refusing every inbound message. Set it and redeploy to re-enable this lane.');
    return NextResponse.json({ error: 'Webhook signature verification is not configured.' }, { status: 503 });
  }

  const valid = await signatureIsValid(raw, request.headers.get('x-hub-signature-256'), secret);
  if (!valid) {
    // 401, not 403: this is an authentication failure and saying "forbidden" would
    // imply the sender was known but not allowed, which is not what happened.
    console.warn('[social/webhook] rejected a POST with a missing or invalid X-Hub-Signature-256 - no lead stored, no message sent');
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Malformed payload.' }, { status: 400 });
  }

  if (!['whatsapp_business_account', 'page', 'instagram'].includes(body?.object)) {
    return NextResponse.json({ error: 'Unsupported Meta webhook payload.' }, { status: 404 });
  }
  await primeComplaints();
  const alertsAdded = captureComplaints(body);
  const alertsSaved = await flushComplaints();
  if (!alertsSaved.ok) return NextResponse.json({ error: 'Complaint alerts could not be saved.' }, { status: 503 });
  if (body.object !== 'whatsapp_business_account') {
    return NextResponse.json({ ok: true, alertsAdded, persisted: true });
  }

  // autoReplyWhatsApp stages into the durable outbox, so prime it BEFORE the
  // read-modify-write. Unprimed it would extend the per-instance copy and the
  // reply would vanish on the next cold start - while Meta still counts the
  // message as delivered and the lead as answered.
  await primeOutreach();

  if (body?.object !== 'whatsapp_business_account') {
    return NextResponse.json({ error: 'Not a WhatsApp webhook payload.' }, { status: 404 });
  }

  const messages = parsePayload(body);
  const stored = [];
  const replies = [];
  for (const m of messages) {
    if (!m.from) continue;
    const snippet = (m.text || m.caption || `[${m.type}]`).slice(0, 300);
    const result = appendLead({
      platform: 'whatsapp',
      source: 'webhook',
      leadName: m.profileName || m.from,
      messageSnippet: snippet,
      phone: m.from,
      status: 'new',
    });
    stored.push({ from: m.from, ok: result.ok, added: result.added, score: result.score, tags: result.tags });

    // Mandate #3: auto-send tailored product/service info to buyer-intent
    // messages. This is a light, immediate action (no heavy resources).
    //
    // Only reachable now that the signature above verifies, so this is no longer
    // an open relay for sending WhatsApp messages from the Boss's number to
    // anyone who can reach the URL.
    if (m.from) {
      const reply = await autoReplyWhatsApp({ from: m.from, message: snippet, profileName: m.profileName || '' });
      replies.push({ from: m.from, replied: reply.replied, stagedId: reply.staged, error: reply.error });
    }
  }

  // Await the durable write. Every reply staged above is queued, not saved, and a
  // fire-and-forget flush dies with the response - which here means WhatsApp
  // customers get no reply and nothing says so.
  const persisted = await flushOutreach();
  return NextResponse.json({ ok: true, received: messages.length, stored, replies, persisted, alertsAdded });
}
