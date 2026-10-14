/**
 * Signed, expiring media links for external platform fetches.
 *
 * WHY THIS IS SEPARATE AND WHY IT SIGNS ITSELF. The Blob store is PRIVATE, so a
 * blob URL is not fetchable by anyone - which is the point, and also the problem:
 * TikTok and social platforms fetch media with anonymous GET requests. The URL
 * must be on our domain, not *.private.blob.vercel-storage.com, so a route must
 * serve the bytes and is public by necessity.
 *
 * "Public because platforms need it" is exactly how an open door happens, so every
 * request must carry a signature this module produced. Properties:
 *
 *   - HMAC-SHA256 over the pathname AND the expiry, so the signature cannot be
 *     moved to a different file (pathname is inside the MAC, not just alongside
 *     it) and cannot be extended by editing the query string (expiry is too).
 *   - Expiry is checked AFTER the MAC is verified, for the same reason as the
 *     webhook: the MAC first means an attacker learns nothing from the timing of
 *     the expiry branch.
 *   - TTL is capped. A caller cannot ask for a link valid for a year; the cap is
 *     enforced here rather than trusted from the caller.
 *   - Fail closed with no signing key. A media route that serves everything when
 *     its key is missing is not a media route, it is a public file server.
 *
 * The signing key is derived from AUTH_PASSWORD with a domain-separated purpose
 * string rather than being a new secret, so there is nothing extra to provision
 * and no chance of the two drifting apart. Deriving rather than reusing directly
 * means the media key can never be used to forge a login.
 */

const enc = new TextEncoder();

/** Longest a link may live, regardless of what the caller asks for. */
export const MAX_TTL_SECONDS = 6 * 60 * 60; // 6 hours.

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const buf = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Derive the media signing key from AUTH_PASSWORD.
 * Domain separation via a fixed purpose label: this key can sign media links and
 * nothing else, even though it is derived from a secret that also authenticates
 * sessions.
 */
export async function mediaSigningKey(authPassword) {
  const base = String(authPassword || '').trim();
  if (!base) return '';
  return hmacHex(base, 'pctg:tiktok-media-link:v1');
}

/** Constant-time compare. */
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Mint a signed link.
 * @returns {Promise<{ ok: true, url: string, pathname: string, expiresAt: number } | { ok: false, error: string }>}
 */
export async function createSignedMediaUrl({
  pathname,
  origin,
  route = '/api/public/media',
  ttlSeconds = MAX_TTL_SECONDS,
  authPassword,
} = {}) {
  const key = await mediaSigningKey(authPassword);
  if (!key) return { ok: false, error: 'Media links cannot be signed: no signing key is configured.' };
  if (route !== '/api/public/media' && route !== '/api/public/upload-media') {
    return { ok: false, error: 'A supported public media route is required.' };
  }

  const path = String(pathname || '').trim();
  if (!path) return { ok: false, error: 'A media pathname is required.' };

  // Clamp rather than trust: an over-long TTL is a permanently-public file.
  const ttl = Math.min(Math.max(1, Number(ttlSeconds) || 0), MAX_TTL_SECONDS);
  const expiresAt = Math.floor(Date.now() / 1000) + ttl;
  const sig = await hmacHex(key, `${path}.${expiresAt}`);

  const base = String(origin || '').replace(/\/+$/, '');
  const qs = new URLSearchParams({ p: path, exp: String(expiresAt), sig });
  return { ok: true, url: `${base}${route}?${qs.toString()}`, pathname: path, expiresAt };
}

/**
 * Verify a signed link.
 *
 * @returns {Promise<{ ok: true, pathname: string } | { ok: false, status: number, error: string }>}
 */
export async function verifySignedMedia({ pathname, expiresAt, sig, authPassword, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const key = await mediaSigningKey(authPassword);
  if (!key) return { ok: false, status: 503, error: 'Media links are not configured.' };

  const path = String(pathname || '').trim();
  if (!path) return { ok: false, status: 400, error: 'A media pathname is required.' };
  if (!sig) return { ok: false, status: 401, error: 'A signature is required.' };

  const exp = Number(expiresAt);
  if (!Number.isFinite(exp)) return { ok: false, status: 400, error: 'A valid expiry is required.' };

  const expected = await hmacHex(key, `${path}.${exp}`);
  if (!safeEqual(String(sig).toLowerCase(), expected)) {
    return { ok: false, status: 401, error: 'Invalid signature.' };
  }
  // Only after the MAC passes, so the timing of this branch leaks nothing.
  if (nowSec > exp) return { ok: false, status: 401, error: 'This media link has expired.' };

  return { ok: true, pathname: path };
}