import { NextResponse } from 'next/server';
import { verify, SESSION_COOKIE } from './auth';

export function apiOk(data = {}) {
  return NextResponse.json({ ok: true, ...data });
}

export function apiError(error, status = 400, code) {
  const body = { ok: false, error: String(error || 'Unknown error') };
  if (code) body.code = code;
  return NextResponse.json(body, { status });
}

/**
 * Gate every API route behind the session cookie.
 *
 * HISTORY - this function was a stub: `requireAuth()` took no arguments and
 * always returned null. Because ~45 call sites were written as
 *   const authError = await requireAuth(request); if (authError) return authError;
 * every one of those guards silently did nothing. The studio had ZERO
 * enforced authentication, not partial. The signing helper existed and login
 * minted a correct cookie; the check was simply never wired up.
 *
 * DESIGN RULES
 *  - Fail CLOSED when a password is configured. An unset/missing cookie must
 *    never mean "allowed" (the rule that let gpuPerformanceTier() return 0 and
 *    be treated as "no opinion").
 *  - Fail OPEN when AUTH_PASSWORD is not configured, because deploying an
 *    active gate with no password would lock the operator out of his own
 *    studio. That state is reported honestly as authEnabled:false rather than
 *    pretending to be secure.
 *  - Enforce the expiry. verify() only checks the HMAC signature; it never
 *    looks at the embedded `exp`, so SESSION_TTL_MS was decorative and a token
 *    stayed valid indefinitely. We parse and check it here.
 */
export async function requireAuth(request) {
  const password = process.env.AUTH_PASSWORD;
  if (!password) return null; // auth not enabled; see authEnabled:false

  // No request object (some call sites call requireAuth() with no args) can
  // never be authenticated, so fail closed rather than treating it as a pass.
  const token = request?.cookies?.get?.(SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
  }

  const valid = await verify(token, password);
  if (!valid) {
    return NextResponse.json({ ok: false, error: 'Invalid session.' }, { status: 401 });
  }

  // Token format is `<expMillis>.<hexSig>` - verify() validated the signature
  // over the prefix, so the prefix is trustworthy only now that it checks out.
  const exp = Number(token.slice(0, token.lastIndexOf('.')));
  if (!Number.isFinite(exp) || Date.now() > exp) {
    return NextResponse.json({ ok: false, error: 'Session expired.' }, { status: 401 });
  }

  return null;
}

export function sanitizeFilename(name) {
  return String(name || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 255);
}
