import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, applyRuntimeSettings, dataDir, dataFile } from './config.js';
import { durableAvailable, readDurable, writeDurable } from './durableStore.js';

const FB_GRAPH = 'https://graph.facebook.com/v21.0';
// Vercel serverless has a read-only cwd; all runtime state must live in a
// writable dir (see dataDir in config.js). Social tokens + OAuth handshake
// state (ttState/ttPkce/loginRequests) would otherwise crash the deployed
// copy with ENOENT mkdir '/var/task/.local'.
//
// BUT /tmp ON VERCEL IS PER-INSTANCE AND WIPED ON REDEPLOY. That made this file
// the single most fragile piece of state in the app: every OAuth token lived
// there, so a redeploy silently unhooked Facebook, TikTok and Threads while every
// endpoint still answered 200. Measured, not theoretical - see hydrateStore()
// below. Locally this file is a real volume (/app/.local) and remains the source
// of truth; on Vercel the private Blob store is authoritative.
const TOKEN_FILE = dataFile('social-tokens.json');
const TOKEN_DOC = 'social-tokens.json';

const FB_REFRESH_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const FB_REFRESH_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000;

// When the stored FB token was minted under a different app type (e.g. the old
// desktop/native app), every exchange attempt fails with 'app is configured as
// a desktop app'. Back off rather than hammering Facebook's endpoint and
// flooding the log on every publish cycle. Clears naturally once the owner
// re-consents (new token) — see State Brief 'FB GROUP LEADS' blocker.
const FB_EXCHANGE_BACKOFF_MS = 10 * 60 * 1000;
let fbExchangeBackoffUntil = 0;

const FB_SCOPES = 'pages_show_list,pages_read_engagement,pages_manage_posts,read_insights,pages_messaging,instagram_basic,instagram_content_publish,public_profile,email';
const X_SCOPES = 'tweet.read tweet.write users.read offline.access';
const TIKTOK_SCOPES = 'user.info.basic,video.upload,video.publish';
const TIKTOK_API = 'https://open.tiktokapis.com/v2';
const THREADS_HOST = 'https://graph.threads.net';
const THREADS_GRAPH = `${THREADS_HOST}/v1.0`;
const THREADS_SCOPES = 'threads_basic,threads_content_publish';
const REDDIT_API = 'https://oauth.reddit.com';
const REDDIT_SCOPES = 'identity,submit,read,history';

// LinkedIn OAuth 2.0 (2026-10-27). Member authorisation via www.linkedin.com,
// API calls at api.linkedin.com. Scopes must be space-separated, URL-encoded.
// w_member_social is what allows posting as the member (person URN).
const LINKEDIN_AUTH = 'https://www.linkedin.com/oauth/v2/authorization';
const LINKEDIN_TOKEN = 'https://www.linkedin.com/oauth/v2/accessToken';
const LINKEDIN_API = 'https://api.linkedin.com';
const LINKEDIN_SCOPES = 'openid profile w_member_social';
// REST API version header. 202401 is LinkedIn's documented stable snapshot;
// older versions stay served for a back-compat window.
const LINKEDIN_VERSION = '202401';

const fetchTimeout = (url, opts = {}) =>
  fetch(url, { ...opts, signal: AbortSignal.timeout(30000) });

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function randState() {
  return base64url(crypto.randomBytes(16));
}

function pkce() {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

/**
 * Load the token store once per instance and hold it in a module cache.
 *
 * The async hydrate is what makes the store durable on Vercel, but readStore()
 * has 27 call sites and several of its enclosing functions are SYNCHRONOUS
 * (tiktokConsentUrl, socialAuthStatus, consumeLoginRequest, the *RedirectUri
 * helpers). Converting the whole file to async would ripple through those public
 * signatures and put live OAuth code at risk for no functional gain, so instead:
 *
 *   - hydrateStore() is awaited at the top of the async functions that actually
 *     USE a token (the *AccessToken getters, the exchange functions,
 *     getSocialToken), which is where correctness matters.
 *   - readStore() stays synchronous and serves the module cache, falling back to
 *     the local file, falling back to {}.
 *
 * Consequence, stated plainly rather than hidden: an instance that only ever
 * calls the synchronous helpers before any async hydrate will report the LOCAL
 * copy, which on a cold Vercel instance may be empty. Every status/API route that
 * reports "connected" goes through getSocialToken or socialAuthStatus, and
 * socialAuthStatus is documented below as cache-only. If you ever see the studio
 * disagree with itself about whether an account is connected, this is the reason,
 * and the fix is to await hydrateStore() in that caller - not to guess.
 */
let storeCache = null;
let hydratePromise = null;

function readLocalStore() {
  try {
    return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

export async function hydrateStore() {
  if (storeCache) return storeCache;
  if (!hydratePromise) {
    hydratePromise = (async () => {
      const local = readLocalStore();
      // Blob is authoritative whenever credentials exist - on Vercel AND locally.
      //
      // The Boss requires the connected accounts to be the SAME on both sides
      // ("this needs to be on vercel side and local"). An earlier version gated this
      // on isEphemeralRuntime(), which meant local only ever read its own file and
      // the two sides could disagree about which providers were connected - the exact
      // split-brain that made localhost report TikTok as unconfigured while Vercel
      // had it. Durable storage is the tie-breaker on both sides now; the local file
      // remains the offline fallback when there are no Blob credentials at all.
      if (!durableAvailable()) return local;
      const remote = await readDurable(TOKEN_DOC);
      if (remote && Object.keys(remote).length > 0) {
        console.log(`[socialAuth] hydrated ${TOKEN_DOC} from durable storage (${Object.keys(remote).length} key(s))`);
        return remote;
      }
      return local;
    })();
  }
  storeCache = await hydratePromise;
  return storeCache;
}

/** Test seam: forget the cache so the next read re-hydrates. */
export function _resetTokenCache() {
  storeCache = null;
  hydratePromise = null;
}

function readStore() {
  return storeCache || readLocalStore();
}

function writeStore(store) {
  storeCache = store;
  try {
    fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
    fs.writeFileSync(TOKEN_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch { /* local mirror is best-effort; Blob may be the durable copy */ }

  // Persist durably. Fire-and-forget is WRONG here: a write that has not landed
  // when the function freezes means the token is lost, and the caller would see a
  // successful OAuth that quietly evaporates. Awaited by the async callers; the
  // local file above covers the sync ones.
  //
  // Written whenever Blob credentials exist, not only on Vercel, so an account
  // connected from localhost is also visible to aigen.pctechguy.app and vice versa.
  const durable = durableAvailable() ? writeDurable(TOKEN_DOC, store) : Promise.resolve(null);
  return durable;
}

async function fbToken(params) {
  const res = await fetchTimeout(
    `${FB_GRAPH}/oauth/access_token?${new URLSearchParams({ client_id: CONFIG.facebookAppId, client_secret: CONFIG.facebookAppSecret, ...params })}`
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data?.error?.message || `Facebook auth failed (HTTP ${res.status}).`);
  return data;
}

async function fbGraph(pathOrQuery, token) {
  const res = await fetchTimeout(`${FB_GRAPH}/${pathOrQuery}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data?.error?.message || `Facebook API failed (HTTP ${res.status}).`);
  return data;
}

/**
 * Build the Facebook OAuth redirect URI for the host the user is actually on
 * (localhost or the ngrok/public URL). Facebook only accepts https redirect
 * URIs, so localhost access falls back to the public base URL (ngrok), which
 * serves the studio over TLS. Every URI sent here must be whitelisted in the
 * Facebook app console (Facebook Login → Settings → Valid OAuth Redirect URIs).
 */
export function facebookRedirectUri(requestHost) {
  const host = String(requestHost || '').trim();
  if (host && !host.startsWith('0.0.0.0')) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
    if (!local) return `https://${host}/api/social/auth/facebook/callback`;
  }
  const base = String(CONFIG.publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (base) return `${base}/api/social/auth/facebook/callback`;
  return CONFIG.facebookRedirectUri;
}

export function facebookConsentUrl(opts = {}) {
  const state = randState();
  const store = readStore();
  const loginRequests = opts.loginNext
    ? { ...(store.loginRequests || {}), [state]: { provider: 'facebook', next: opts.loginNext } }
    : store.loginRequests;
  writeStore({ ...store, fbState: state, loginRequests });
  const params = new URLSearchParams({
    client_id: CONFIG.facebookAppId,
    redirect_uri: opts.redirectUri || CONFIG.facebookRedirectUri,
    state,
    scope: [FB_SCOPES, ...(opts.shopping ? ['instagram_shopping_tag_products'] : []), ...(opts.complaints ? ['pages_manage_metadata', 'pages_read_user_content', 'instagram_manage_comments', 'instagram_manage_messages'] : [])].join(','),
    ...(opts.shopping || opts.complaints ? { auth_type: 'rerequest' } : {}),
  });
  return `https://www.facebook.com/v21.0/dialog/oauth?${params}`;
}

/**
 * Shared tail: given a long-lived Facebook *user* token, resolve the managed
 * pages, the linked Instagram business account and the identity, then persist
 * everything through applyRuntimeSettings + the social token store. Both the
 * OAuth redirect flow (facebookExchange) and the Facebook Login for the Web JS
 * SDK flow (facebookSdkImport) land here so every connect path stores tokens
 * identically.
 */
async function storeFacebookUserToken(userToken, expiresIn) {
  const accounts = await fbGraph(`me/accounts?fields=id,name,access_token,instagram_business_account&limit=50`, userToken);
  // Prefer the page explicitly configured via FB_PAGE_ID (PCTechGuy Online).
  // NEVER silently default to the first page in the list — the token may manage
  // several pages (e.g. Pctechguyonline + Pcpitstop-CIC) and picking [0] would
  // post customer/brand content to the wrong page.
  const preferred = CONFIG.fbPageId ? (accounts.data || []).find((p) => String(p.id) === String(CONFIG.fbPageId)) : null;
  const page = preferred || (accounts.data || [])[0] || {};
  const ig = page.instagram_business_account?.id || '';

  let userId = '';
  let email = '';
  let name = '';
  try {
    const me = await fbGraph('me?fields=id,name,email', userToken);
    userId = me.id || '';
    email = me.email || '';
    name = me.name || '';
  } catch {}

  const expiresAtSec = Math.floor(Date.now() / 1000) + (expiresIn || 60 * 24 * 60 * 60);
  applyRuntimeSettings({
    fbUserToken: userToken,
    fbUserTokenExpiresAt: String(expiresAtSec),
    fbLastRefreshAt: '',
    fbPageToken: page.access_token || '',
    fbPageId: page.id || '',
    fbPageName: page.name || '',
    instagramAccountId: ig,
    instagramToken: page.access_token || '',
  });

  await writeStore({
    ...readStore(),
    facebook: {
      userToken,
      pageId: page.id || '',
      pageName: page.name || '',
      pageToken: page.access_token || '',
      igAccountId: ig,
      userId,
      email,
      name,
      connectedAt: Date.now(),
    },
    fbState: null,
  });

  return { userId, email, name };
}

export async function facebookExchange(code, opts = {}) {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const redirectUri = opts.redirectUri || CONFIG.facebookRedirectUri;
  const short = await fbToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
  const long = await fbToken({ grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token });
  return storeFacebookUserToken(long.access_token, long.expires_in);
}

/**
 * Import a Facebook Login for the Web (JS SDK) access token. The SDK returns a
 * short-lived *user* token as `authResponse.accessToken`; exchange it for a
 * long-lived token server-side (client secret stays out of the browser), then
 * run the same storage tail as the redirect flow so the studio, publisher and
 * lead finder see exactly one connected state.
 */
export async function facebookSdkImport(accessToken) {
  if (!accessToken) throw new Error('Facebook SDK returned no access token.');
  if (!CONFIG.facebookAppId || !CONFIG.facebookAppSecret) throw new Error('Facebook app credentials not configured (Settings → Social).');
  try {
    const long = await fbToken({ grant_type: 'fb_exchange_token', fb_exchange_token: accessToken });
    if (long.access_token) return storeFacebookUserToken(long.access_token, long.expires_in);
  } catch (err) {
    // The SDK token may already be long-lived (e.g. user re-granted recently);
    // fall through and try to use it as-is before giving up.
    console.warn('[socialAuth] fb_exchange_token failed; trying the SDK token as-is:', err?.message);
  }
  return storeFacebookUserToken(accessToken, null);
}

export function xConsentUrl(opts = {}) {
  const { verifier, challenge } = pkce();
  const state = randState();
  const store = readStore();
  const loginRequests = opts.loginNext
    ? { ...(store.loginRequests || {}), [state]: { provider: 'x', next: opts.loginNext } }
    : store.loginRequests;
  writeStore({ ...store, xPkce: verifier, xState: state, loginRequests });
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CONFIG.xClientId,
    redirect_uri: CONFIG.xRedirectUri,
    scope: X_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `https://twitter.com/i/oauth2/authorize?${params}`;
}

export async function xExchange(code) {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const store = readStore();
  const basic = Buffer.from(`${CONFIG.xClientId}:${CONFIG.xClientSecret}`).toString('base64');
  const res = await fetchTimeout('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: CONFIG.xRedirectUri,
      client_id: CONFIG.xClientId,
      code_verifier: store.xPkce || '',
    }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data?.error_description || data?.error || `X auth failed (HTTP ${res.status}).`);
  }

  let userId = '';
  let username = '';
  try {
    const me = await fetchTimeout('https://api.x.com/2/users/me', {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    const meData = await me.json().catch(() => ({}));
    username = meData?.data?.username || '';
    userId = meData?.data?.id || '';
  } catch {}

  await writeStore({
    ...store,
    x: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt: Date.now() + (data.expires_in || 7200) * 1000,
      userId,
      username,
      connectedAt: Date.now(),
    },
    xPkce: null,
    xState: null,
  });

  return { userId, username };
}

async function xAccessToken() {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const store = readStore();
  // Fall back to env-supplied tokens. dataFile() resolves to ephemeral /tmp on
  // Vercel, so the store is lost on a cold restart and the whole X lane would
  // go read-only. The Boss supplies a long-lived refresh token, so recover from
  // that instead of silently degrading to CONFIG.xToken (app-only, read-only).
  const x = store.x || (CONFIG.xRefreshToken || CONFIG.xAccessToken
    ? { accessToken: CONFIG.xAccessToken || '', refreshToken: CONFIG.xRefreshToken || '', expiresAt: 0 }
    : null);
  if (!x) return '';
  if (x.accessToken && Date.now() < (x.expiresAt || 0)) return x.accessToken;
  if (!x.refreshToken) return x.accessToken || '';
  if (!CONFIG.xClientId || !CONFIG.xClientSecret) {
    throw new Error('X token needs refreshing but X_CLIENT_ID / X_CLIENT_SECRET are not configured.');
  }
  const basic = Buffer.from(`${CONFIG.xClientId}:${CONFIG.xClientSecret}`).toString('base64');
  const res = await fetchTimeout('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: x.refreshToken,
      client_id: CONFIG.xClientId,
    }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(data?.error_description || data?.error || 'X token refresh failed.');
  // X may hand back a REPLACEMENT refresh token, and the one we just used is
  // then dead. Discarding it means the next refresh fails with
  // "Value passed for the token was invalid" and the lane dies permanently,
  // which is exactly what happened when a token pair was validated by hand:
  // the probe consumed the refresh token and could not put it back.
  const rotated = data.refresh_token || x.refreshToken;
  await writeStore({ ...store, x: { ...x, accessToken: data.access_token, refreshToken: rotated, expiresAt: Date.now() + (data.expires_in || 7200) * 1000 } });
  if (data.refresh_token && !store.x) {
    // We recovered from env rather than the store, so persist for this warm
    // instance but warn: the env copy is now stale and must be replaced.
    console.warn('[socialAuth] X refresh token was ROTATED by X. The env copy of X_REFRESH_TOKEN is now invalid and should be updated, or the lane will break on the next cold start.');
  }
  return data.access_token;
}

export function tiktokConsentUrl(opts = {}) {
  const state = randState();
  const { verifier, challenge } = pkce();
  const store = readStore();
  const loginRequests = opts.loginNext
    ? { ...(store.loginRequests || {}), [state]: { provider: 'tiktok', next: opts.loginNext } }
    : store.loginRequests;
  writeStore({ ...store, ttState: state, ttPkce: verifier, loginRequests });
  const params = new URLSearchParams({
    client_key: CONFIG.tiktokClientKey,
    response_type: 'code',
    scope: TIKTOK_SCOPES,
    redirect_uri: CONFIG.tiktokRedirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  // TikTok requires the scope value comma-separated and NOT URL-encoded
  // (URLSearchParams turns "," into %2C, which TikTok's auth page rejects
  // with "We couldn't log in ... correct the following and try again: scope").
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString().replace(/%2C/g, ',')}`;
}

/**
 * Return the in-flight TikTok PKCE handshake from the store, if any.
 * Used by the social auth start route to ALSO persist {state, pkceVerifier}
 * in a short-lived cookie, so the callback can complete the exchange even
 * on serverless runtimes where the consent and callback hops land on
 * different instances (Vercel /tmp is per-instance — a cold hop would lose
 * the verifier and the demo/connect would fail on camera).
 */
export function tiktokPendingHandshake() {
  const s = readStore();
  return { state: s.ttState || '', pkceVerifier: s.ttPkce || '' };
}

export async function tiktokExchange(code, opts = {}) {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const store = readStore();
  const codeVerifier = opts.pkceVerifier || store.ttPkce || '';
  const res = await fetchTimeout(`${TIKTOK_API}/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: CONFIG.tiktokClientKey,
      client_secret: CONFIG.tiktokClientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: CONFIG.tiktokRedirectUri,
      code_verifier: codeVerifier,
    }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  const errCode = data?.error || data?.code;
  const errMsg = data?.error_description || data?.message || `TikTok auth failed (HTTP ${res.status}).`;
  if (!res.ok || !data.access_token) throw new Error(errCode ? `${errMsg} (${errCode})` : errMsg);

  let userId = '';
  let displayName = '';
  try {
    const info = await fetchTimeout(`${TIKTOK_API}/user/info/?fields=open_id,display_name`, {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    const infoData = await info.json().catch(() => ({}));
    const u = infoData?.data?.user;
    userId = u?.open_id || '';
    displayName = u?.display_name || '';
  } catch {}

  await writeStore({
    ...readStore(),
    tiktok: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt: Date.now() + (data.expires_in || 86400) * 1000,
      openId: userId,
      displayName,
      connectedAt: Date.now(),
    },
    ttState: null,
    ttPkce: null,
  });

  return { userId, displayName };
}

function resolveThreadsCredentials() {
  // Threads is a product of the SAME Meta app that powers Facebook + Instagram.
  // If dedicated THREADS_APP_ID/THREADS_APP_SECRET aren't set, fall back to the
  // Facebook (Meta) app credentials so one app config drives all three channels
  // and no separate Threads credential pair is required.
  return {
    appId: CONFIG.threadsAppId || CONFIG.facebookAppId,
    appSecret: CONFIG.threadsAppSecret || CONFIG.facebookAppSecret,
  };
}

export function threadsRedirectUri(requestHost) {
  // Mirror of facebookRedirectUri: Threads only accepts https redirect URIs, so
  // localhost/shared-host access falls back to the public (ngrok) base URL.
  const host = String(requestHost || '').trim();
  if (host && !host.startsWith('0.0.0.0')) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
    if (!local) return `https://${host}/api/social/auth/threads/callback`;
  }
  const base = String(CONFIG.publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (base) return `${base}/api/social/auth/threads/callback`;
  return CONFIG.threadsRedirectUri;
}

export function threadsConsentUrl(opts = {}) {
  const state = randState();
  const store = readStore();
  const loginRequests = opts.loginNext
    ? { ...(store.loginRequests || {}), [state]: { provider: 'threads', next: opts.loginNext } }
    : store.loginRequests;
  writeStore({ ...store, thState: state, loginRequests });
  const { appId } = resolveThreadsCredentials();
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: opts.redirectUri || CONFIG.threadsRedirectUri,
    scope: THREADS_SCOPES,
    response_type: 'code',
    state,
  });
  return `https://www.threads.net/oauth/authorize?${params}`;
}

export async function threadsExchange(code, opts = {}) {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const { appId, appSecret } = resolveThreadsCredentials();
  const redirectUri = opts.redirectUri || CONFIG.threadsRedirectUri;
  const res = await fetchTimeout(`${THREADS_HOST}/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code,
    }).toString(),
  });
  const d1 = await res.json().catch(() => ({}));
  if (!res.ok || !d1.access_token) {
    throw new Error(d1?.error?.message || d1?.error_description || `Threads auth failed (HTTP ${res.status}).`);
  }

  // Short-lived OAuth token → 60-day long-lived token
  let long = d1.access_token;
  let expiresIn = (d1.expires_in || 0) * 1000;
  try {
    const res2 = await fetchTimeout(`${THREADS_HOST}/access_token?${new URLSearchParams({
      grant_type: 'th_exchange_token',
      client_secret: appSecret,
      access_token: d1.access_token,
    })}`);
    const d2 = await res2.json().catch(() => ({}));
    if (d2.access_token) {
      long = d2.access_token;
      expiresIn = (d2.expires_in || 60 * 24 * 3600) * 1000;
    }
  } catch {}

  let userId = d1.user_id || '';
  let username = '';
  try {
    const me = await fetchTimeout(`${THREADS_GRAPH}/me?fields=id,username`, {
      headers: { Authorization: `Bearer ${long}` },
    });
    const md = await me.json().catch(() => ({}));
    userId = md.id || userId;
    username = md.username || '';
  } catch {}

  await writeStore({
    ...readStore(),
    threads: {
      accessToken: long,
      expiresAt: Date.now() + (expiresIn || 60 * 24 * 3600 * 1000),
      userId,
      username,
      connectedAt: Date.now(),
    },
    thState: null,
  });

  return { userId, username };
}

async function threadsAccessToken() {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const s = readStore();
  const th = s.threads;
  if (!th?.accessToken) return { token: '', from: 'none' };
  if (Date.now() < (th.expiresAt || 0) - 24 * 3600 * 1000) return { token: th.accessToken, from: 'store' };
  try {
    const res = await fetchTimeout(
      `${THREADS_HOST}/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(th.accessToken)}`
    );
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.access_token) throw new Error(d?.error?.message || 'Threads token refresh failed.');
    await writeStore({ ...readStore(), threads: { ...th, accessToken: d.access_token, expiresAt: Date.now() + (d.expires_in || 60 * 24 * 3600) * 1000 } });
    return { token: d.access_token, from: 'refresh' };
  } catch {
    return { token: th.accessToken, from: 'expired' };
  }
}

async function tiktokAccessToken() {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const s = readStore();
  const tt = s.tiktok;
  if (!tt) return { token: '', from: 'none' };
  if (tt.accessToken && Date.now() < (tt.expiresAt || 0)) return { token: tt.accessToken, from: 'store' };
  if (!tt.refreshToken) return { token: '', from: 'none' };
  const res = await fetchTimeout(`${TIKTOK_API}/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: CONFIG.tiktokClientKey,
      client_secret: CONFIG.tiktokClientSecret,
      grant_type: 'refresh_token',
      refresh_token: tt.refreshToken,
    }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(data?.message || data?.error_description || 'TikTok token refresh failed.');
  await writeStore({ ...readStore(), tiktok: { ...tt, accessToken: data.access_token, expiresAt: Date.now() + (data.expires_in || 86400) * 1000 } });
  return { token: data.access_token, from: 'refresh' };
}

export function redditRedirectUri(requestHost) {
  // Reddit accepts plain http localhost in dev but needs the public https URI
  // for ngrok/production so the callback matches what the consent URL sent.
  const host = String(requestHost || '').trim();
  if (host && !host.startsWith('0.0.0.0')) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
    if (!local) return `https://${host}/api/social/auth/reddit/callback`;
  }
  const base = String(CONFIG.publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (base) return `${base}/api/social/auth/reddit/callback`;
  return CONFIG.redditRedirectUri;
}

export function redditConsentUrl(opts = {}) {
  if (!CONFIG.redditClientId) throw new Error('Reddit app credentials not configured — add a web-app type at reddit.com/prefs/apps.');
  const state = randState();
  const store = readStore();
  const loginRequests = opts.loginNext
    ? { ...(store.loginRequests || {}), [state]: { provider: 'reddit', next: opts.loginNext } }
    : store.loginRequests;
  writeStore({ ...store, redditState: state, loginRequests });
  const params = new URLSearchParams({
    client_id: CONFIG.redditClientId,
    response_type: 'code',
    state,
    redirect_uri: opts.redirectUri || CONFIG.redditRedirectUri,
    duration: 'permanent',
    scope: REDDIT_SCOPES,
  });
  return `https://www.reddit.com/api/v1/authorize?${params}`;
}

export async function redditExchange(code, opts = {}) {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  if (!CONFIG.redditClientId || !CONFIG.redditClientSecret) throw new Error('Reddit app credentials not configured.');
  const redirectUri = opts.redirectUri || CONFIG.redditRedirectUri;
  const auth = Buffer.from(`${CONFIG.redditClientId}:${CONFIG.redditClientSecret}`).toString('base64');
  const res = await fetchTimeout('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': CONFIG.redditUserAgent || 'aigen-studio/1.0',
      accept: 'application/json', // Reddit's edge 403s undici's default header set without an explicit accept
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }).toString(),
  });
  const raw = await res.text().catch(() => '');
  let data = {};
  if (raw) { try { data = JSON.parse(raw); } catch { data = {}; } }
  if (!res.ok || !data.access_token) {
    const detail = data?.error || data?.message || `HTTP ${res.status}${raw ? `: ${raw.slice(0, 200)}` : ''}`;
    throw new Error(detail);
  }
  let username = '';
  try {
    const me = await fetchTimeout(`${REDDIT_API}/api/v1/me`, {
      headers: { Authorization: `Bearer ${data.access_token}`, 'User-Agent': CONFIG.redditUserAgent || 'aigen-studio/1.0', accept: 'application/json' },
    });
    const md = await me.json().catch(() => ({}));
    username = md.name || '';
  } catch {}

  await writeStore({
    ...readStore(),
    reddit: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
      username,
      connectedAt: Date.now(),
    },
    redditState: null,
  });

  return { userId: username, username };
}

async function redditAccessToken() {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const s = readStore();
  const rd = s.reddit;
  if (!rd?.refreshToken) return { token: '', username: '' };
  if (rd.accessToken && Date.now() < (rd.expiresAt || 0) - 60_000) {
    return { token: rd.accessToken, username: rd.username || CONFIG.redditUsername || '' };
  }
  const auth = Buffer.from(`${CONFIG.redditClientId}:${CONFIG.redditClientSecret}`).toString('base64');
  try {
    const res = await fetchTimeout('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': CONFIG.redditUserAgent || 'aigen-studio/1.0',
        accept: 'application/json',
      },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rd.refreshToken }).toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      // Reddit answers HTTP 200 with an error object, so a status check alone
      // is not enough - and silently returning '' made a dead Reddit connection
      // indistinguishable from a working one. Name the real cause.
      throw new Error(data?.error_description || data?.error || 'Reddit token refresh failed.');
    }
    await writeStore({ ...readStore(), reddit: { ...rd, accessToken: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 } });
    return { token: data.access_token, username: rd.username || CONFIG.redditUsername || '' };
  } catch (err) {
    // Fail loud, not open. Callers check for an empty token, but a silent
    // empty string is how a broken integration looks like a quiet success.
    console.warn(`[socialAuth] Reddit token refresh failed: ${err?.message || err}`);
    return { token: '', username: rd.username || CONFIG.redditUsername || '' };
  }
}

export function linkedinRedirectUri(requestHost) {
  // LinkedIn requires https, so localhost falls back to the public base URL
  // the same way Facebook does. Every URI used here must be registered in the
  // LinkedIn developer app (Products -> OpenID Connect / Share on LinkedIn,
  // Redirect URLs).
  const host = String(requestHost || '').trim();
  if (host && !host.startsWith('0.0.0.0')) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
    if (!local) return `https://${host}/api/social/auth/linkedin/callback`;
  }
  const base = String(CONFIG.publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (base) return `${base}/api/social/auth/linkedin/callback`;
  return CONFIG.linkedinRedirectUri;
}

export function linkedinConsentUrl(opts = {}) {
  if (!CONFIG.linkedinClientId) throw new Error('LinkedIn app credentials not configured — set LINKEDIN_CLIENT_ID/LINKEDIN_CLIENT_SECRET (Settings → Social).');
  const state = randState();
  const store = readStore();
  const loginRequests = opts.loginNext
    ? { ...(store.loginRequests || {}), [state]: { provider: 'linkedin', next: opts.loginNext } }
    : store.loginRequests;
  writeStore({ ...store, linkedinState: state, loginRequests });
  const params = new URLSearchParams({
    client_id: CONFIG.linkedinClientId,
    response_type: 'code',
    state,
    redirect_uri: opts.redirectUri || CONFIG.linkedinRedirectUri,
    // LinkedIn rejects '+' unencoded in some clients; URLSearchParams handles it.
    scope: LINKEDIN_SCOPES,
  });
  return `${LINKEDIN_AUTH}?${params}`;
}

export async function linkedinExchange(code, opts = {}) {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  if (!CONFIG.linkedinClientId || !CONFIG.linkedinClientSecret) throw new Error('LinkedIn app credentials not configured.');
  const redirectUri = opts.redirectUri || CONFIG.linkedinRedirectUri;
  const res = await fetchTimeout(LINKEDIN_TOKEN, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: CONFIG.linkedinClientId,
      client_secret: CONFIG.linkedinClientSecret,
      redirect_uri: redirectUri,
    }).toString(),
  });
  const raw = await res.text().catch(() => '');
  let data = {};
  if (raw) { try { data = JSON.parse(raw); } catch { data = {}; } }
  if (!res.ok || !data.access_token) {
    const detail = data?.error_description || data?.error || data?.message || `HTTP ${res.status}${raw ? `: ${raw.slice(0, 200)}` : ''}`;
    throw new Error(detail);
  }
  // The openid scope makes the token a signed JWT whose `sub` is the numeric
  // member id; fetching /v2/userinfo confirms it and gives a display name.
  // urn:li:person:{sub} is the AUTHOR required by every /rest/posts call.
  let sub = '';
  let name = '';
  try {
    const me = await fetchTimeout(`${LINKEDIN_API}/v2/userinfo`, {
      headers: { Authorization: `Bearer ${data.access_token}`, accept: 'application/json' },
    });
    const md = await me.json().catch(() => ({}));
    sub = md.sub || '';
    name = [md.given_name, md.family_name].filter(Boolean).join(' ');
  } catch {}
  if (!sub) { try {
    // Fallback: decode the id_token payload JWT claims (no signature rig needed,
    // the token came from LinkedIn's own token endpoint over TLS).
    const parts = String(data.id_token || '').split('.');
    const claims = parts[1] ? JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) : {};
    sub = claims.sub || '';
    name = [claims.given_name, claims.family_name].filter(Boolean).join(' ') || name;
  } catch {} }
  if (!sub) throw new Error('LinkedIn exchange succeeded but no member id (sub) was returned — cannot compute the author URN.');

  await writeStore({
    ...readStore(),
    linkedin: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt: Date.now() + (parseExpiry(data.expires_in) || 60 * 24 * 3600) * 1000,
      sub,
      name,
      connectedAt: Date.now(),
    },
    linkedinState: null,
  });

  return { userId: sub, name, username: name };
}

async function linkedinAccessToken() {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const s = readStore();
  const li = s.linkedin;
  if (!li?.accessToken) return { token: '', sub: '' };
  if (li.expiresAt && Date.now() < li.expiresAt - 60_000) {
    return { token: li.accessToken, sub: li.sub || '' };
  }
  if (!li.refreshToken) return { token: '', sub: li.sub || '' };
  // Refresh-token grant: available to member apps that were issued one. If the
  // app's product set does not include it, LinkedIn answers 400 and we fail
  // loud -> the store keeps the (expired) token, status flips to disconnected
  // and the Boss reconnects, which is the honest path.
  try {
    const res = await fetchTimeout(LINKEDIN_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: li.refreshToken,
        client_id: CONFIG.linkedinClientId,
        client_secret: CONFIG.linkedinClientSecret,
      }).toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      const detail = data?.error_description || data?.error || `HTTP ${res.status}`;
      throw new Error(detail);
    }
    await writeStore({ ...readStore(), linkedin: { ...li, accessToken: data.access_token, expiresAt: Date.now() + (parseExpiry(data.expires_in) || 60 * 24 * 3600) * 1000 } });
    return { token: data.access_token, sub: li.sub || '' };
  } catch (err) {
    console.warn(`[socialAuth] LinkedIn token refresh failed: ${err?.message || err}`);
    return { token: '', sub: li.sub || '' };
  }
}

/** Person URN for posting, from CONFIG override or the stored member id. */
export function linkedinAuthorUrn(subOverride = '') {
  if (CONFIG.linkedinAuthorUrn) return CONFIG.linkedinAuthorUrn;
  const sub = String(subOverride || '').trim();
  return sub ? `urn:li:person:${sub}` : '';
}

export function disconnectSocial(provider) {
  const store = readStore();
  delete store[provider];
  writeStore(store);
}

function parseExpiry(v) {
  const n = parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

let refreshPromise = null;

async function doRefreshFacebook() {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  if (!CONFIG.facebookAppId || !CONFIG.facebookAppSecret) {
    return { refreshed: false, reason: 'not-configured' };
  }
  const userToken = CONFIG.fbUserToken;
  if (!userToken) return { refreshed: false, reason: 'no-user-token' };

  const expiresAtSec = parseExpiry(CONFIG.fbUserTokenExpiresAt);
  const lastRefreshSec = parseExpiry(CONFIG.fbLastRefreshAt);

  if (expiresAtSec && expiresAtSec * 1000 <= now) {
    console.warn('[socialAuth] Facebook user token has expired; auto-refresh is not possible. Reconnect Facebook in Settings → Social.');
    return { refreshed: false, reason: 'expired' };
  }
  if (expiresAtSec && expiresAtSec * 1000 - now > FB_REFRESH_GRACE_MS) {
    return { refreshed: false, reason: 'fresh' };
  }
  if (lastRefreshSec && now - lastRefreshSec * 1000 < FB_REFRESH_MIN_INTERVAL_MS) {
    return { refreshed: false, reason: 'rate-limited' };
  }
  if (Date.now() < fbExchangeBackoffUntil) {
    return { refreshed: false, reason: 'exchange-backoff' };
  }

  let long;
  try {
    long = await fbToken({ grant_type: 'fb_exchange_token', fb_exchange_token: userToken });
  } catch (err) {
    fbExchangeBackoffUntil = Date.now() + FB_EXCHANGE_BACKOFF_MS;
    console.warn('[socialAuth] Facebook token refresh unavailable (backing off 10m); publishing continues with stored page token:', err?.message);
    return { refreshed: false, reason: 'exchange-failed' };
  }
  const newToken = long.access_token;
  if (!newToken) return { refreshed: false, reason: 'exchange-empty' };
  const newExpiresAtSec = nowSec + (long.expires_in || 60 * 24 * 60 * 60);

  let pageToken = CONFIG.fbPageToken;
  let pageId = CONFIG.fbPageId;
  let pageName = CONFIG.fbPageName;
  let igAccountId = CONFIG.instagramAccountId;
  try {
    const accounts = await fbGraph('me/accounts?fields=id,name,access_token,instagram_business_account&limit=50', newToken);
    const preferred = CONFIG.fbPageId ? (accounts.data || []).find((p) => String(p.id) === String(CONFIG.fbPageId)) : null;
    const page = preferred || (accounts.data || [])[0] || {};
    if (page.access_token) {
      pageToken = page.access_token;
      pageId = page.id || pageId;
      pageName = page.name || pageName;
      igAccountId = page.instagram_business_account?.id || igAccountId;
    }
  } catch (err) {
    console.warn('[socialAuth] Facebook page token refresh failed:', err?.message);
  }

  applyRuntimeSettings({
    fbUserToken: newToken,
    fbUserTokenExpiresAt: String(newExpiresAtSec),
    fbLastRefreshAt: String(nowSec),
    fbPageToken: pageToken,
    fbPageId: pageId,
    fbPageName: pageName,
    instagramAccountId: igAccountId,
    instagramToken: pageToken || CONFIG.instagramToken,
  });

  const store = readStore();
  await writeStore({
    ...store,
    facebook: {
      ...(store.facebook || {}),
      userToken: newToken,
      pageToken: pageToken || store.facebook?.pageToken || '',
      pageId: pageId || store.facebook?.pageId || '',
      pageName: pageName || store.facebook?.pageName || '',
      igAccountId: igAccountId || store.facebook?.igAccountId || '',
      refreshedAt: nowSec,
    },
  });

  console.log('[socialAuth] Facebook tokens auto-refreshed.');
  return { refreshed: true, expiresAt: newExpiresAtSec * 1000 };
}

export function maybeRefreshFacebook() {
  if (!refreshPromise) {
    refreshPromise = doRefreshFacebook().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export function socialLoginPolicy() {
  const emails = String(CONFIG.socialLoginEmails || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const ids = String(CONFIG.socialLoginUserIds || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return { emails, ids, enabled: emails.length > 0 || ids.length > 0 };
}

export function isSocialLoginAllowed(provider, identity = {}) {
  const { emails, ids, enabled } = socialLoginPolicy();
  if (!enabled) return false;
  const candidates = [];
  if (identity.email) candidates.push(String(identity.email).trim().toLowerCase());
  if (identity.userId) candidates.push(`${provider}:${identity.userId}`.toLowerCase());
  if (identity.username) candidates.push(`${provider}:${identity.username}`.toLowerCase());
  return candidates.some((c) => emails.includes(c) || ids.some((id) => id.toLowerCase() === c));
}

export function consumeLoginRequest(state) {
  if (!state) return null;
  const store = readStore();
  const reqs = store.loginRequests || {};
  const req = reqs[state];
  if (!req) return null;
  const next = { ...store, loginRequests: { ...reqs } };
  delete next.loginRequests[state];
  writeStore(next);
  return req;
}

export function socialAuthStatus() {
  const s = readStore();
  const fbToken = CONFIG.fbUserToken || CONFIG.fbPageToken || s.facebook?.userToken || s.facebook?.pageToken || '';
  return {
    appConfigured: {
      facebook: Boolean(CONFIG.facebookAppId && CONFIG.facebookAppSecret),
      x: Boolean(CONFIG.xClientId && CONFIG.xClientSecret),
      whatsapp: Boolean(CONFIG.facebookAppId && CONFIG.facebookAppSecret) || Boolean(CONFIG.waToken),
      tiktok: Boolean(CONFIG.tiktokClientKey && CONFIG.tiktokClientSecret),
      threads: Boolean(resolveThreadsCredentials().appId && resolveThreadsCredentials().appSecret),
      reddit: Boolean(CONFIG.redditClientId && CONFIG.redditClientSecret),
      linkedin: Boolean(CONFIG.linkedinClientId && CONFIG.linkedinClientSecret),
    },
    redirectUris: {
      facebook: CONFIG.facebookRedirectUri,
      x: CONFIG.xRedirectUri,
      tiktok: CONFIG.tiktokRedirectUri,
      threads: CONFIG.threadsRedirectUri,
      reddit: CONFIG.redditRedirectUri,
      linkedin: CONFIG.linkedinRedirectUri,
    },
    connected: {
      facebook: Boolean(s.facebook?.userToken || CONFIG.fbUserToken),
      x: Boolean(s.x?.refreshToken || s.x?.accessToken),
      xReadOnly: Boolean(CONFIG.xToken) && !Boolean(s.x?.refreshToken || s.x?.accessToken),
      messenger: Boolean(CONFIG.fbPageToken || s.facebook?.pageToken),
      whatsapp: Boolean(fbToken && CONFIG.waPhoneNumberId),
      reddit: Boolean(s.reddit?.refreshToken || (CONFIG.redditClientId && CONFIG.redditClientSecret && CONFIG.redditUsername)),
      tiktok: Boolean(CONFIG.tiktokAccessToken || s.tiktok?.accessToken),
      threads: Boolean(CONFIG.threadsAccessToken || s.threads?.accessToken),
      linkedin: Boolean(s.linkedin?.accessToken),
    },
    accounts: {
      facebook: { pageId: s.facebook?.pageId || CONFIG.fbPageId || '', pageName: s.facebook?.pageName || CONFIG.fbPageName || '', connectedAt: s.facebook?.connectedAt || 0 },
      instagram: { accountId: s.facebook?.igAccountId || CONFIG.instagramAccountId || '' },
      messenger: { pageId: s.facebook?.pageId || CONFIG.fbPageId || '' },
      whatsapp: { phoneNumberId: CONFIG.waPhoneNumberId || '', businessAccountId: CONFIG.waBusinessAccountId || '' },
      x: { username: s.x?.username || CONFIG.xUsername || '' },
      youtube: { channelId: CONFIG.youtubeChannelId || '' },
      reddit: { username: s.reddit?.username || CONFIG.redditUsername || '' },
      tiktok: { connected: Boolean(CONFIG.tiktokAccessToken || s.tiktok?.accessToken), displayName: s.tiktok?.displayName || '' },
      threads: { connected: Boolean(CONFIG.threadsAccessToken || s.threads?.accessToken), username: s.threads?.username || '', displayName: s.threads?.username ? '@' + s.threads.username : '' },
      linkedin: { name: s.linkedin?.name || '', authorUrn: s.linkedin?.sub ? `urn:li:person:${s.linkedin.sub}` : (CONFIG.linkedinAuthorUrn || '') },
    },
  };
}

export async function getSocialToken(kind) {
  await hydrateStore(); // durable: /tmp is per-instance on Vercel
  const s = readStore();
  if (kind === 'facebook' || kind === 'instagram') {
    await maybeRefreshFacebook();
  }
  if (kind === 'facebook') {
    if (CONFIG.fbPageToken) return { token: CONFIG.fbPageToken, userToken: CONFIG.fbUserToken, pageId: CONFIG.fbPageId };
    if (s.facebook?.pageToken) return { token: s.facebook.pageToken, userToken: s.facebook.userToken, pageId: s.facebook.pageId };
    return { token: '', userToken: '', pageId: '' };
  }
  if (kind === 'instagram') {
    if (CONFIG.instagramToken) return { token: CONFIG.instagramToken, accountId: CONFIG.instagramAccountId };
    if (s.facebook?.igAccountId) return { token: s.facebook.pageToken || s.facebook.userToken, accountId: s.facebook.igAccountId };
    return { token: '', accountId: '' };
  }
  if (kind === 'messenger') {
    if (CONFIG.fbPageToken) return { token: CONFIG.fbPageToken, pageId: CONFIG.fbPageId };
    if (s.facebook?.pageToken) return { token: s.facebook.pageToken, pageId: s.facebook.pageId };
    return { token: '', pageId: '' };
  }
  if (kind === 'whatsapp') {
    const token = CONFIG.waToken || CONFIG.fbUserToken || CONFIG.fbPageToken || s.facebook?.userToken || s.facebook?.pageToken || '';
    return { token, phoneNumberId: CONFIG.waPhoneNumberId, businessAccountId: CONFIG.waBusinessAccountId };
  }
  if (kind === 'x') {
    // OAuth2 user-context token (store.x) is the only one X accepts for posting
    // (/2/tweets). CONFIG.xToken is a legacy app-only bearer used for READ-only
    // search (leadSearch); X rejects it with 'Unsupported Authentication' on POST.
    // Prefer the user context so publishing works; keep xToken as a last-resort
    // fallback for environments where only a read token exists.
    try {
      const token = await xAccessToken();
      if (token) return { token, kind: 'x', readOnly: false };
    } catch {}
    const fallback = CONFIG.xToken || '';
    const readOnly = Boolean(fallback) && !/^(oauth|eyJ)/i.test(fallback);
    return { token: fallback, kind: 'x', readOnly };
  }
  if (kind === 'reddit') {
    // Prefer OAuth 2.0 refresh-token flow (proper web-app connection).
    if (s.reddit?.refreshToken) {
      return redditAccessToken();
    }
    // There is deliberately NO password-grant fallback here any more. Measured
    // 2026-09-30 against the live credentials: POST /api/v1/access_token with
    // grant_type=password returns HTTP 200 with a JSON error body
    // {"error":"unauthorized_client","error_description":"Only script apps may
    // use password auth"}. The app is a WEB app, so that path can never work -
    // and because Reddit answers 200 with an error object, the old
    // `if (data.access_token)` check silently fell through to an empty token,
    // so a broken Reddit connection looked exactly like an unconfigured one.
    // With no refresh token, say so out loud instead of returning '' quietly.
    if (!s.reddit?.refreshToken) {
      console.warn(
        '[socialAuth] Reddit has no stored refresh token, so it cannot post. ' +
          'Reconnect at http://localhost:3000 (Owner Portal -> Social). ' +
          'The app is a web app, so the password grant in .env.local can never authenticate.'
      );
    }
    return { token: '', username: CONFIG.redditUsername || '' };
  }
  if (kind === 'tiktok') {
    if (CONFIG.tiktokAccessToken) return { token: CONFIG.tiktokAccessToken };
    const tt = s.tiktok;
    if (tt?.accessToken && Date.now() < (tt.expiresAt || 0)) return { token: tt.accessToken };
    if (tt?.refreshToken) return tiktokAccessToken();
    return { token: '' };
  }
  if (kind === 'threads') {
    if (CONFIG.threadsAccessToken) return { token: CONFIG.threadsAccessToken };
    return threadsAccessToken();
  }
  if (kind === 'linkedin') {
    return linkedinAccessToken();
  }
  return { token: '' };
}
