import fs from 'node:fs';
import path from 'node:path';
import { readRuntimeJson, writeRuntimeJson } from './runtimeStore.js';

const TRENDS_FILE = path.join(process.cwd(), 'public', 'content', 'trends.json');

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const COOKIE_JAR = new Map();

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const jitter = (base) => base * (0.75 + Math.random() * 0.5);

/**
 * raceWithTimeout — run a promise but give up after `ms` so one slow/blocked
 * upstream call can never stall the whole panel (the orphaned fetch is still
 * aborted by its own AbortSignal.timeout and just ignored).
 */
function raceWithTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label || 'task'} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function stripJsonP(text) {
  const s = String(text || '');
  const idx = s.indexOf('{');
  const arr = s.indexOf('[');
  const start = idx === -1 ? arr : arr === -1 ? idx : Math.min(idx, arr);
  if (start < 0) return null;
  try {
    return JSON.parse(s.slice(start));
  } catch {
    return null;
  }
}

function absorbCookies(res) {
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const cookieHeader = res.headers.get('set-cookie');
  const parts = [];
  for (const c of setCookies) parts.push(c.split(';')[0]);
  if (cookieHeader) for (const c of cookieHeader.split(',')) parts.push(c.split(';')[0]);
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq < 1) continue;
    const name = p.slice(0, eq).trim();
    const val = p.slice(eq + 1);
    COOKIE_JAR.set(name, val);
  }
  return parts.length > 0;
}

function cookieString() {
  const names = ['NID', '_NID', 'AEC', 'SOCS', 'OTZ'];
  const parts = names.map((n) => COOKIE_JAR.get(n)).filter(Boolean);
  return parts.length ? `Cookie: ${parts.join('; ')}` : '';
}

async function seedCookies() {
  try {
    const res = await fetch('https://trends.google.com/trends/explore?date=now%201-d&q=x', {
      redirect: 'follow',
      headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-GB,en;q=0.9' },
      signal: AbortSignal.timeout(15000),
    });
    absorbCookies(res);
  } catch {}
}

/**
 * fetchWithRetry — one real fetch wrapped in retry/backoff so a transient
 * 429/403/network blip doesn't fail the whole keyword set.
 */
async function fetchWithRetry(url, { headers = {}, timeout = 20000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
      if (res.status === 429 || res.status === 403) {
        lastErr = new Error(`HTTP ${res.status}`);
        await sleep(jitter(1500 * (attempt + 1)));
        continue;
      }
      absorbCookies(res);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { res, text: await res.text() };
    } catch (err) {
      if (err.name === 'AbortError') lastErr = new Error('timeout');
      else lastErr = err;
      if (attempt < retries) await sleep(jitter(900 * (attempt + 1)));
    }
  }
  throw lastErr || new Error('fetch failed');
}

function enc(o) {
  return encodeURIComponent(JSON.stringify(o));
}

let SEEDED = false;

async function ensureCookies() {
  // Google sets the cookie as "NID" (upper-case); check both spellings so a
  // successful seed actually marks the jar as warm and we stop re-seeding.
  if (SEEDED && (COOKIE_JAR.get('NID') || COOKIE_JAR.get('nid'))) return;
  // Fire-and-forget: seeding is best-effort. The explore call below works
  // without a warm jar (UA + Accept-Language suffice in most cases), so never
  // block the first real request on a cookie page that 429s.
  seedCookies().catch(() => {});
  SEEDED = true;
}

async function getExplore(keyword, { geo = 'GB', time = 'today 3-m' } = {}) {
  await ensureCookies();
  const req = {
    comparisonItem: [{ keyword, geo, time }],
    category: 0,
    property: '',
  };
  const url = `https://trends.google.com/trends/api/explore?hl=en-US&tz=0&req=${enc(req)}`;
  const { text } = await fetchWithRetry(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'en-GB,en;q=0.9',
      'Referer': 'https://trends.google.com/',
      ...(cookieString() ? { Cookie: cookieString().replace(/^Cookie: /, '') } : {}),
    },
  });
  const data = stripJsonP(text);
  if (!data || !Array.isArray(data.widgets)) throw new Error('unexpected explore payload');
  return data.widgets;
}

async function getWidgetData(endpoint, widget, token) {
  const reqJson = widget.request || {};
  const url = `https://trends.google.com/trends/api/${endpoint}?hl=en-US&tz=0&req=${enc(reqJson)}&token=${encodeURIComponent(token)}`;
  const { text } = await fetchWithRetry(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'en-GB,en;q=0.9',
      'Referer': 'https://trends.google.com/',
      ...(cookieString() ? { Cookie: cookieString().replace(/^Cookie: /, '') } : {}),
    },
  });
  const data = stripJsonP(text);
  if (!data) throw new Error(`unexpected ${endpoint} payload`);
  return data;
}

function handleValue(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return Math.round((v[0] || 0) * 100) / 100;
  return v;
}

function timeline(widget, token) {
  return getWidgetData('widgetdata/multiline', widget, token);
}

async function relatedQueries(widget, token) {
  const d = await getWidgetData('widgetdata/relatedqueries', widget, token);
  const ranked = d?.default?.rankedList?.[0];
  const rising = (ranked?.rankedKeyword || []).map((r) => ({ query: r.query, value: r.value }));
  return rising.slice(0, 12);
}

function localNumber(n) {
  const x = Number(n);
  if (!isFinite(x) || x < 0) return null;
  if (x >= 1000000) return `${(x / 1000000).toFixed(1)}M`;
  if (x >= 1000) return `${(x / 1000).toFixed(1)}K`;
  return String(Math.round(x) || 0);
}

export function readTrends() {
  return readRuntimeJson(['content', 'trends.json'], { keywords: [], pulledAt: null });
}

export function writeTrends(data) {
  // Must not write into the deployment bundle: on Vercel /var/task is read-only.
  return writeRuntimeJson(['content', 'trends.json'], data);
}

/**
 * Google Autocomplete — a public, cookie-free endpoint that works even when
 * the unofficial trends API is rate-limited. Returns the search terms people
 * actually type for a seed keyword (great for buyer-intent + AEO discovery).
 */
async function autocomplete(keyword) {
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=en-GB&gl=GB&q=${encodeURIComponent(keyword)}`;
  const { text } = await fetchWithRetry(url, {
    headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json, text/plain, */*' },
    timeout: 15000,
    retries: 1,
  });
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const arr = Array.isArray(parsed) ? parsed[1] : [];
  return (Array.isArray(arr) ? arr : []).slice(0, 8);
}

export function normalizeKeyword(kw) {
  const k = String(kw || '').trim();
  if (/.*pc|gaming pc|custom pc|prebuilt pc|gaming laptop|graphics card|gpu|rtx|rx |ryzen|core i|cpu|processor|monitor|gaming/i.test(k)) return k;
  return `pc ${k}`;
}

export async function fetchTrends(keywords, { geo = 'GB', apiKey = '' } = {}) {
  const list = Array.isArray(keywords) && keywords.length ? keywords.map(normalizeKeyword).slice(0, 5) : ['gaming pc'];
  const out = [];
  const errors = {};
  const via = apiKey ? 'api' : 'scrape';

  // Per-keyword budget: Google rate-limits the unofficial API aggressively
  // (429s), and a single keyword failing slowly used to eat 60s+ of sequential
  // retries. Each keyword now runs in parallel against a hard budget; if we
  // can't get live chart data in time we fall back to Google Autocomplete
  // (fast, public, UK buyer-intent terms) so the panel always answers.
  const KEYWORD_BUDGET_MS = 16000;
  const AUTOC_PLETE_BUDGET_MS = 8000;

  const fetchOne = async (keyword) => {
    const fallback = async (reason) => {
      try {
        const suggestions = await raceWithTimeout(autocomplete(keyword), AUTOC_PLETE_BUDGET_MS, 'autocomplete');
        if (suggestions.length) {
          out.push({ keyword, geo, points: [], related: suggestions.map((s) => ({ query: s, value: null })), source: 'autocomplete' });
          return;
        }
      } catch {}
      errors[keyword] = reason.message;
    };

    let points = [];
    let rising = [];
    try {
      if (apiKey) {
        const apiRes = await raceWithTimeout(callTrendsApi(keyword, apiKey), KEYWORD_BUDGET_MS, 'trends-api');
        points = apiRes.points;
        rising = apiRes.rising;
      } else {
        const collected = await raceWithTimeout((async () => {
          let widgets;
          try {
            widgets = await getExplore(keyword, { geo });
          } catch (err) {
            // Cookie went stale mid-run — re-seed once and try again before giving up.
            SEEDED = false;
            COOKIE_JAR.clear();
            widgets = await getExplore(keyword, { geo });
          }
          const timelineWidget = widgets.find((w) => w.id === 'TIMELINE_INTEREST_BY_DATE');
          const relatedWidget = widgets.find((w) => w.id === 'RELATED_QUERIES');
          const result = { points: [], rising: [] };
          if (timelineWidget?.token) {
            const tl = await timeline(timelineWidget, timelineWidget.token);
            result.points = (tl?.default?.timelineData || [])
              .map((p) => ({ date: new Date(p.time * 1000).toISOString().slice(0, 10), value: handleValue(p.value) }))
              .filter((p) => p.value != null);
          }
          if (relatedWidget?.token && relatedWidget.request) {
            try {
              result.rising = await relatedQueries(relatedWidget, relatedWidget.token);
            } catch {}
          }
          return result;
        })(), KEYWORD_BUDGET_MS, 'trends-scrape');
        points = collected.points;
        rising = collected.rising;
      }
    } catch (err) {
      // Timeout or blocked (429/403/no data) — drop to autocomplete fast.
      await fallback(err);
      return;
    }

    if (points.length || rising.length) {
      out.push({ keyword, geo, points, related: rising, source: 'trends' });
    } else {
      await fallback(new Error('no data returned'));
    }
  };

  // All keywords in parallel with a small stagger so we don't hammer Google
  // with one identical request blitz (also keeps total wall-time ~ one keyword).
  await Promise.allSettled(
    list.map((keyword, i) => (async () => {
      if (i > 0) await sleep(jitter(350));
      await fetchOne(keyword);
    })())
  );

  return { keywords: out, errors, via };
}

async function callTrendsApi(keyword, apiKey) {
  const res = await fetch('https://api.trendsmcp.ai/api', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'get_time_series', source: 'google search', keyword }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Trends API HTTP ${res.status}`);
  const data = await res.json();
  const arr = Array.isArray(data) ? data : data?.data || data?.series || [];
  const points = arr
    .filter((p) => p && p.date && p.value != null)
    .map((p) => ({ date: String(p.date).slice(0, 10), value: Number(p.value) }))
    .filter((p) => isFinite(p.value));
  return { points, rising: [] };
}