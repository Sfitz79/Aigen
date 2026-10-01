import { NextResponse } from 'next/server';
import { verify, SESSION_COOKIE } from '@/lib/auth';

/**
 * Network-boundary auth gate.
 *
 * This previously exported a bare `NextResponse.next()`, so it ran on every
 * request and enforced nothing. A file that looks like a security control but
 * always passes is worse than no file: it gives a false impression that the app
 * is protected. (Next.js 16 renamed middleware to "proxy" and it defaults to the
 * Node.js runtime, so the Web Crypto helpers in lib/auth are usable here.)
 *
 * Proxy is necessary in addition to per-route requireAuth() because static files
 * served straight out of public/ NEVER reach a route handler - notably
 * public/leads/leads.csv, which is customer PII and would otherwise be readable
 * by anyone who guesses the path.
 *
 * Fails open only when AUTH_PASSWORD is unset, so enabling it is an explicit,
 * reversible act by the operator rather than a deploy that locks them out.
 *
 * `/api/config` is deliberately NOT public. Every consumer of it (StudioShell,
 * StudioContext, SocialPanel, GeniePanel, MailPanel) renders inside the
 * authenticated shell, and the /login page never fetches it. When it was
 * allowlisted here, an unauthenticated GET returned 65 fields including the
 * first six characters of the live Gemini, Facebook Page, WhatsApp and
 * Photoroom credentials, the mail server host and account prefix, the
 * WhatsApp number and every provider object id. Masking a key and then serving
 * the mask to the world is not masking. Identity-checked before every allowlist
 * entry was added, not after.
 */

// Must be statically analysable constants - Next.js ignores dynamic matchers.
const PUBLIC_PREFIXES = [
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/session',
  // OAuth must complete without a session cookie: the provider redirects the
  // browser here straight from consent. The social.pctechguy.app callback lane
  // resolves to these same paths.
  '/api/social/auth/',
  // Inbound provider webhooks cannot present a session cookie.
  '/api/social/webhook',
  '/api/health/',
  /*
   * Cron/heartbeat lane. Added 2026-10-01, and it is not optional.
   *
   * Measured: enabling AUTH_PASSWORD made every /api/cron/ call fail 401 at the
   * proxy, BEFORE the route's own CRON_SECRET check ran. The GitHub Actions
   * heartbeat (every 5 min) and the daily Vercel cron both died silently -
   * the workforce stopped running entirely, with no error anywhere the Boss
   * would see. A network gate that blocks the automation the product is built
   * on is worse than no gate.
   *
   * This stays safe: these routes authenticate with CRON_SECRET themselves and
   * verify it in code. The proxy gate and the route gate are separate layers,
   * and this one simply must not be the one that decides.
   */
  '/api/cron/',
];

const PUBLIC_EXACT = new Set([
  '/login',
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
  '/favicon.ico',
  '/icon.png',
]);

// Real static assets only. Deliberately NOT excluding .json/.csv/.txt, because
// those are the data files we need to gate (leads.csv lives in public/).
const ASSET_PATH = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|eot|css|js|mjs|map|mp4|webm|mp3|wav)$/i;

function isPublic(pathname) {
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p))) return true;
  return false;
}

export async function proxy(request) {
  const password = process.env.AUTH_PASSWORD;
  // Auth not configured: preserve current behaviour and do not pretend to be
  // secured. /api/config reports authEnabled:false so this is visible.
  if (!password) return NextResponse.next();

  const { pathname } = request.nextUrl;

  if (isPublic(pathname)) return NextResponse.next();
  if (ASSET_PATH.test(pathname)) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    const valid = await verify(token, password);
    const exp = Number(token.slice(0, token.lastIndexOf('.')));
    if (valid && Number.isFinite(exp) && Date.now() <= exp) return NextResponse.next();
  }

  // Browsers get the login page; API/XHR callers get a 401 JSON body so they
  // surface a real error instead of parsing HTML as data.
  const wantsJson = pathname.startsWith('/api/')
    || request.headers.get('accept')?.includes('application/json') === true;

  if (wantsJson) {
    return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = '/login';
  loginUrl.search = '';
  if (pathname !== '/') loginUrl.searchParams.set('next', pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
