import { NextResponse } from 'next/server';
import { verify, SESSION_COOKIE } from '@/lib/auth';
import { matchesBearerToken } from '@/lib/serviceToken';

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
  // Inbound provider webhooks cannot present a session cookie. Both the Meta
  // WhatsApp handler and the TikTok status handler live under this prefix and
  // both authenticate themselves (X-Hub-Signature-256 / TikTok-Signature) rather
  // than relying on this gate. Verified against
  // developers.tiktok.com/doc/webhooks-verification: the signed payload is
  // `timestamp + "." + rawBody`, which is what makes a captured request
  // unreplayable.
  '/api/social/webhook',
  /*
   * `/api/health` WITHOUT the trailing slash. Measured 2026-10-07: the entry was
   * only ever `'/api/health/'`, and isPublic() tests exact-or-prefix, so the
   * exact path `/api/health` never matched and an unauthenticated GET came back
   * 401 - on a route whose entire job is to answer "is the stack up?" without
   * credentials. Every monitor in the ecosystem probes that exact path.
   *
   * Declared without the slash, because the prefix test covers both forms:
   * `/api/health` matches exactly, and `/api/health/storage` startsWith it.
   */
  '/api/health',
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

/*
 * PATTERNS, because the OAuth lane needs exactly one shape exempted and a prefix
 * cannot express "one shape".
 *
 * What was wrong, measured 2026-10-01: the allowlist carried the prefix
 * '/api/social/auth/', which covers THREE routes, not one:
 *
 *   /api/social/auth/[provider]              the consent start  - legitimately public
 *   /api/social/auth/[provider]/callback     the OAuth return  - MUST be public
 *   /api/social/auth/[provider]/disconnect   wipes stored tokens - MUST NOT be public
 *
 * Only the callback genuinely cannot carry a session cookie, because the provider
 * redirects the browser there from a different registrable domain
 * (pctechguy.app -> facebook.com -> social.pctechguy.app), so the cookie is not
 * sent at all. The other two run entirely inside the logged-in studio.
 *
 * The prefix meant anyone on the internet could POST
 * /api/social/auth/facebook/disconnect and wipe the Boss's stored OAuth tokens
 * for any provider - no session, no secret, no signature. A "convenience" entry in
 * an allowlist is still an authorization decision.
 *
 * The consent start is safe to gate: the Boss reaches it via window.open() from
 * the authenticated studio on the same origin, and the session cookie is
 * SameSite=Lax, which IS sent on a top-level navigation. Verified in
 * src/app/api/auth/login/route.js.
 */
const PUBLIC_PATTERNS = [
  // /api/social/auth/<provider>/callback, and nothing else under that prefix.
  /^\/api\/social\/auth\/[^/]+\/callback\/?$/,
  /*
   * The TikTok media route, and ONLY it.
   *
   * TikTok's PULL_FROM_URL fetches media with an anonymous GET and the URL must
   * be on the domain verified with TikTok. Two facts collide: our Blob store is
   * private, so its URLs are not fetchable, and the studio is behind
   * AUTH_PASSWORD, so root returns 307 to /login. This route is therefore public
   * by necessity.
   *
   * Being public does NOT mean being open. Every request must carry an HMAC over
   * the pathname AND the expiry, minted by src/lib/mediaLinks.js, and the route
   * resolves an opaque id through the publish registry rather than accepting a
   * filesystem path - so there is no traversal surface and no way to name a file
   * that was never published here. See scripts/verify-media-links.mjs.
   *
   * Anchored and exact on purpose. A prefix would also expose
   * /api/public/media/anything-else, which does not exist yet but will.
   */
  /^\/api\/public\/media\/?$/,
  /*
   * Owner-uploaded images and videos are stored in the private Blob store. Social
   * platforms cannot present a studio session cookie, so these capability URLs
   * are public only when the HMAC, expiry and private Blob pathname all validate.
   */
  /^\/api\/public\/upload-media\/?$/,
];

const PUBLIC_EXACT = new Set([
  '/login',
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
  '/favicon.ico',
  '/icon.png',
  // TikTok domain verification FILE. TikTok's Content Posting API portal offers
  // a file upload as well as a meta tag, and the file route is the one that
  // actually works: the verifier's fetch did not present a user agent this gate
  // recognises (TikTokBot, TikTokSpider both matched and were served 200 with
  // the tag, and Verify still failed), so the meta-tag-only fix was measured
  // insufficient rather than merely untested.
  //
  // This is ONE exact filename, deliberately not a prefix and deliberately not a
  // .txt wildcard. .txt is excluded from ASSET_PATH on purpose, because
  // public/leads/leads.csv is customer PII served straight out of public/ and
  // never reaches a route handler - widening .txt would publish the lead list.
  //
  // The file is 68 bytes and must stay byte-exact; it is copied verbatim from the
  // Boss's download and verified by SHA256, because a BOM or a trailing newline
  // (69 or 71 bytes) is exactly the kind of quiet mismatch that produces
  // "couldn't find your verification signature" with nothing else to go on.
  '/tiktokxuS60dz1bSbAYUfYFEWSUKDymW1CxIpo.txt',
]);

// Real static assets only. Deliberately NOT excluding .json/.csv/.txt, because
// those are the data files we need to gate (leads.csv lives in public/).
const ASSET_PATH = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|eot|css|js|mjs|map|mp4|webm|mp3|wav)$/i;

function isPublic(pathname) {
  if (PUBLIC_EXACT.has(pathname)) return true;
  // Boundary-aware: a prefix only matches itself or a child path, never a
  // sibling that merely shares the prefix string (e.g. /api/health must not
  // also match /api/healthfoo or /api/healthbar). Closes the latent
  // auto-exposure hole flagged in the security review (2026-10-28).
  if (PUBLIC_PREFIXES.some((p) => {
    if (pathname === p) return true;
    const boundary = p.endsWith('/') ? p : p + '/';
    return pathname.startsWith(boundary);
  })) return true;
  if (PUBLIC_PATTERNS.some((re) => re.test(pathname))) return true;
  return false;
}

// TikTok's developer domain verification fetches the site root and looks for the
// tiktok-developers-site-verification meta tag. It was failing because:
//   1. robots.txt is "User-agent: * / Disallow: /" - correct for this app, which
//      holds CRM lead names and phone numbers, but it also blocks TikTokBot.
//   2. More importantly, / is auth-gated, so a browser is 307'd to /login. TikTok's
//      verifier does not follow that redirect, so it never saw the tag even though
//      the tag is correctly in <head> in src/app/layout.js.
//
// So we allow EXACTLY the TikTok crawler, on EXACTLY the root, and nothing else.
// Every other agent still gets Disallow: / and still gets the login redirect.
// This is deliberately not a general "let crawlers in" change: widening robots.txt
// for GPTBot/ClaudeBot/PerplexityBot would index a private CRM, and widening the
// auth gate for all of / would expose it.
//
// The response still contains only the login page shell - no customer data - but
// be aware this lets one crawler read that shell. Re-evaluate if lead data ever
// appears in unauthenticated HTML.
//
// AGENT STRING IS DELIBERATELY EXACT, and it is the SAME set as the robots.txt
// TikTokBot/TikTokSpider allow block. An earlier draft of this also matched
// `bytespider` "because ByteDance owns TikTok". That was wrong on two counts:
// robots.txt disallows Bytespider, so proxy and robots.txt disagreed about the
// same agent, and Bytespider is a general web indexer rather than the domain
// verifier. Least privilege: the two files now name the same two agents.
function isTikTokVerifier(pathname, userAgent) {
  return pathname === '/' && /TikTokBot|TikTokSpider/i.test(userAgent || '');
}

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  if (
    request.method === 'POST' &&
    pathname === '/api/generate-media' &&
    matchesBearerToken(
      request.headers.get('authorization'),
      process.env.AIGEN_MEDIA_SERVICE_TOKEN
    )
  ) return NextResponse.next();

  /*
   * REMOTE-MODE PROXY (Boss instruction, 2026-10-06).
   *
   * "aigen.pctechguy.app should just be a proxy seeding its data from localhost."
   *
   * Historically the Vercel deployment at this hostname was an INDEPENDENT copy of
   * the app. That is what caused the two-weeks-of-stale-numbers problem: the public
   * host ran whatever was deployed there, and the Boss ran a Docker container on
   * localhost. Two truths, one product. It also meant every code change had to be
   * deployed twice, which is not a workflow anyone can hold in their head.
   *
   * So when LOCAL_STUDIO_PROXY_URL is set, this deployment stops being a copy and
   * becomes a FORWARDER: requests are rewritten to the local studio reached through
   * the Cloudflare tunnel, and the local app answers with its own live data. The
   * authenticated media-generation service route is the exception: it runs here so
   * it can use the Studio's production provider credentials without routing them
   * through the local app.
   *
   * WHY IT IS HERE, FIRST, BEFORE THE AUTH GATE. The local studio authenticates for
   * itself. If this gate ran first, the Vercel copy would reject requests with its
   * own cookie rules before the request ever reached the app that owns the
   * session, and every login would fail against a machine that is perfectly able
   * to authenticate it.
   *
   * WHY THE TARGET IS AN ENV VAR. A quick-tunnel hostname changes whenever the
   * tunnel restarts. Baking the URL into the build would make a tunnel restart
   * look exactly like a broken deployment. Reading it at request time means a
   * restart needs an env update, not a rebuild of this file.
   *
   * HONEST FAILURE. If the tunnel or the local machine is down, the Boss gets an
   * error from the edge rather than a stale snapshot of the app pretending to be
   * current. That is the intended trade: a visible failure beats a plausible lie.
   */
  const proxyTarget = process.env.LOCAL_STUDIO_PROXY_URL;
  if (proxyTarget) {
    try {
      const target = new URL(proxyTarget);
      const incoming = new URL(request.url);
      // Preserve path and query so OAuth callbacks, asset paths and API calls all
      // arrive at the origin exactly as the browser asked for them.
      return NextResponse.rewrite(new URL(`${target.pathname.replace(/\/$/, '')}${incoming.pathname}${incoming.search}`, target.origin));
    } catch (err) {
      // A malformed target must not silently fall through to the auth gate, which
      // would serve a login page and look like a working-but-locked studio.
      console.error(`[proxy] LOCAL_STUDIO_PROXY_URL is set but unusable (${proxyTarget}): ${err?.message || err}`);
      return new NextResponse('This studio is temporarily unavailable: the local origin is not configured correctly.', { status: 502 });
    }
  }

  const password = process.env.AUTH_PASSWORD;
  // Auth not configured: preserve current behaviour and do not pretend to be
  // secured. /api/config reports authEnabled:false so this is visible.
  if (!password) return NextResponse.next();

  if (
    request.method === 'POST' &&
    pathname === '/api/generate-media' &&
    matchesBearerToken(
      request.headers.get('authorization'),
      process.env.AIGEN_MEDIA_SERVICE_TOKEN
    )
  ) return NextResponse.next();

  if (isPublic(pathname)) return NextResponse.next();
  if (ASSET_PATH.test(pathname)) return NextResponse.next();
  // Next's own build output. This was previously handled by EXCLUDING _next from
  // the matcher below, which made it unreachable from inside this function; the
  // exclusion is now gone (see the matcher comment) so it has to be stated here
  // to keep the same behaviour. Hashed chunks are public by necessity - a login
  // page cannot render without its own CSS - and they contain no CRM data.
  if (pathname === '/_next' || pathname.startsWith('/_next/')) return NextResponse.next();

  // See isTikTokVerifier above: only the TikTok crawler, only on /.
  //
  // REWRITE, not NextResponse.next(). This was the second half of the bug and it
  // is the reason the first fix appeared to do nothing. src/app/page.js does
  // `redirect('/home')`, so letting the request through rendered a 307 to /home,
  // which is auth-gated, which redirected to /login - three hops, ending back
  // where it started, with the tag never served at 200 on the root URL. A rewrite
  // serves the login shell AT / with a 200, and the tag lives in the root layout
  // in src/app/layout.js, so it is in that response.
  //
  // The crawler gets the login page and nothing else. It is not a way in: every
  // other path, and every other agent, still falls through to the checks below.
  if (isTikTokVerifier(pathname, request.headers.get('user-agent'))) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.rewrite(url);
  }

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

/*
 * THE MATCHER MUST NOT EXCLUDE `_next`, AND THAT IS THE WHOLE POINT OF THE PROXY.
 *
 * Measured 2026-10-07. This matcher used to be `'/((?!_next/static|_next/image).*)'`,
 * so proxy() never ran for `/_next/static/**` and the edge served those assets from
 * the Vercel deployment's own build while every other response came from the local
 * studio. Two different builds means two different content hashes, so the page
 * rendered completely unstyled:
 *
 *   /login                                          200 text/html  10627 b
 *   /_next/static/css/795e4b4073907b59.css          404 text/plain       9 b
 *   /_next/static/chunks/app/layout-d74f915a...js   404 text/plain       9 b
 *   /_next/static/chunks/polyfills-42372ed1...js    200       112594 b
 *
 * One asset 200 and eight 404 is the tell: `polyfills` is the one hashed chunk that
 * happens to exist in BOTH builds, so it loaded while everything else failed. Both
 * files were confirmed 200 text/css and 200 application/javascript from
 * localhost:3000 and from the tunnel hostname - the assets were never missing,
 * they were being looked for in the wrong build. This is precisely the "two
 * truths, one product" failure this proxy exists to eliminate; the exclusion
 * reintroduced it for exactly the files needed to render the page.
 *
 * So the matcher now covers every path. The cost is that the auth gate below has
 * to decide about `_next`, and it allows it explicitly (hashed build output is
 * public by necessity). Behaviour for `_next/static` is therefore unchanged from
 * when the matcher excluded it - still public, still served - just served by the
 * origin that actually generated the HTML.
 */
export const config = {
  matcher: ['/((?!_next/static/cache).*)'],
};
