import crypto from 'node:crypto';
import { CONFIG, getGoogleService, dataFile } from './config.js';
import fs from 'node:fs';
import path from 'node:path';

let tokenCache = { token: null, exp: 0 };

const TOKEN_FILE = dataFile('google-tokens.json');

function base64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function readTokens() {
  try {
    return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

export function writeTokens(tokens) {
  fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2), 'utf8');
}

const SCOPES = 'https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/userinfo.email';

async function tokenFromServiceAccount() {
  const svc = getGoogleService();
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify({ iss: svc.client_email, scope: SCOPES, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const signingInput = `${header}.${claims}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), svc.private_key);
  const jwt = `${signingInput}.${base64url(sig)}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(`Google token error: ${data.error_description || data.error || `HTTP ${res.status}`}`);
  return data.access_token;
}

async function tokenFromOAuthClient() {
  if (!CONFIG.googleClientId || !CONFIG.googleClientSecret) throw new Error('Google OAuth client is not configured (Settings → Google).');
  const tokens = readTokens();
  if (!tokens.refresh_token) throw new Error('Google is not connected. Use the "Connect with Google" button on the SEO tab.');
  const body = new URLSearchParams({
    client_id: CONFIG.googleClientId,
    client_secret: CONFIG.googleClientSecret,
    refresh_token: tokens.refresh_token,
    grant_type: 'refresh_token',
  }).toString();
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache, no-store', 'Pragma': 'no-cache' },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(`Google token error: ${data.error_description || data.error || `HTTP ${res.status}`}`);
  return data.access_token;
}

async function getAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache.token && tokenCache.exp > now + 60) return tokenCache.token;
  let token;
  let source = 'unknown';
  try {
    token = await tokenFromServiceAccount();
    source = 'service-account';
  } catch (err) {
    if (String(err.message).includes('No valid Google service-account JSON')) { token = await tokenFromOAuthClient(); source = 'oauth'; }
    else throw err;
  }
  console.log(`[google] access token via ${source} len=${String(token || '').length}`);
  tokenCache = { token, exp: now + 3500 };
  return token;
}

export async function gscQuery({ dimensions = ['query'], startDate, endDate, rowLimit = 25, queryExact } = {}) {
  const token = await getAccessToken();
  if (!CONFIG.gscProperty) throw new Error('GSC property is not configured (e.g. sc-domain:pctechguyonline.com).');
  const body = {
    startDate,
    endDate,
    dimensions,
    rowLimit,
    ...(queryExact
      ? { dimensionFilterGroups: [{ groupType: 'AND', filters: [{ dimension: 'query', operator: 'equals', expression: queryExact }] }] }
      : {}),
  };
  const res = await fetch(
    `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(CONFIG.gscProperty)}/searchAnalytics/query`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    },
  );
  let data = await res.json();
  if (res.status === 401) {
    console.warn('[google] GSC 401 — forcing token refresh and retrying.');
    tokenCache = { token: null, exp: 0 };
    const retryToken = await getAccessToken();
    const retry = await fetch(
      `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(CONFIG.gscProperty)}/searchAnalytics/query`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${retryToken}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      },
    );
    data = await retry.json();
    if (retry.ok) return data.rows || [];
    throw new Error(data?.error?.message || `GSC HTTP ${retry.status}`);
  }
  if (!res.ok) throw new Error(data?.error?.message || `GSC HTTP ${res.status}`);
  return data.rows || [];
}

export async function ga4Report({ dimensions = ['sessionDefaultChannelGroup'], metrics = ['screenPageViews', 'sessions'], startDate, endDate, rowLimit = 25 }) {
  const token = await getAccessToken();
  if (!CONFIG.ga4PropertyId) throw new Error('GA4 property ID is not configured.');
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${CONFIG.ga4PropertyId}:runReport`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      dateRanges: [{ startDate, endDate }],
      dimensions: dimensions.map((name) => ({ name })),
      metrics: metrics.map((name) => ({ name })),
      limit: rowLimit,
    }),
    signal: AbortSignal.timeout(30000),
  });
  let data = await res.json();
  if (res.status === 401) {
    console.warn('[google] GA4 401 — forcing token refresh and retrying.');
    tokenCache = { token: null, exp: 0 };
    const retryToken = await getAccessToken();
    const retry = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${CONFIG.ga4PropertyId}:runReport`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${retryToken}` },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: dimensions.map((name) => ({ name })),
        metrics: metrics.map((name) => ({ name })),
        limit: rowLimit,
      }),
      signal: AbortSignal.timeout(30000),
    });
    data = await retry.json();
    if (retry.ok) return (data.rows || []).map((r) => ({ dims: (r.dimensionValues || []).map((d) => d.value), metrics: r.metricValues.map((m) => Number(m.value)) }));
    throw new Error(data?.error?.message || `GA4 HTTP ${retry.status}`);
  }
  if (!res.ok) throw new Error(data?.error?.message || `GA4 HTTP ${res.status}`);
  return (data.rows || []).map((r) => ({ dims: (r.dimensionValues || []).map((d) => d.value), metrics: r.metricValues.map((m) => Number(m.value)) }));
}

export function authConsentUrl() {
  const params = new URLSearchParams({
    client_id: CONFIG.googleClientId,
    redirect_uri: CONFIG.googleRedirectUri,
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline',
    prompt: 'consent',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeAuthCode(code) {
  if (!CONFIG.googleClientId || !CONFIG.googleClientSecret) throw new Error('Google OAuth client is not configured (Settings → Google).');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: CONFIG.googleClientId,
      client_secret: CONFIG.googleClientSecret,
      redirect_uri: CONFIG.googleRedirectUri,
      grant_type: 'authorization_code',
    }).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  if (!res.ok || !data.refresh_token) throw new Error(`Google auth failed: ${data.error_description || data.error || `HTTP ${res.status}`}`);
  let email = '';
  try {
    const info = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ access_token: data.access_token }).toString(),
      signal: AbortSignal.timeout(15000),
    });
    const infoData = await info.json();
    email = infoData.email || '';
  } catch {}
  writeTokens({ refresh_token: data.refresh_token, email, issued_at: Date.now() });
  return data;
}

export function googleStatus() {
  const tokens = readTokens();
  return {
    method: CONFIG.googleServiceJson && CONFIG.googleServiceJson !== 'null' ? 'service-account' : CONFIG.googleClientId && CONFIG.googleClientSecret ? 'oauth' : 'none',
    oauthConnected: !!tokens.refresh_token,
    connectedEmail: tokens.email || '',
    hasClientId: !!CONFIG.googleClientId,
    hasClientSecret: !!CONFIG.googleClientSecret,
    hasServiceAccount: !!(CONFIG.googleServiceJson && CONFIG.googleServiceJson !== 'null'),
    redirectUri: CONFIG.googleRedirectUri,
  };
}

export function lastNDays(n) {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - n);
  const fmt = (d) => d.toISOString().slice(0, 10);
  return { startDate: fmt(start), endDate: fmt(end) };
}
