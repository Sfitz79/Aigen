import { CONFIG } from './config.js';
import { gscQuery, ga4Report, googleStatus } from './google.js';
import { getSocialToken } from './socialAuth.js';
import { readRuntimeJson, writeRuntimeJson } from './runtimeStore.js';
import { readPageSpeed } from './pagespeed.js';
import { readDurable, writeDurable } from './durableStore.js';

/**
 * ONE live GSC/GA4/PageSpeed fetch, shared by every surface that shows analytics.
 *
 * WHY THIS FILE EXISTS. Measured 2026-10-05, not assumed:
 *
 * 1. The dashboard was reading a FROZEN FILE. /api/dashboard did a plain
 *    fs.readFileSync of public/analytics/overview.json and reported whatever was
 *    committed in git. That file's period was 2026-08-30..2026-09-29 and it had
 *    last been written 2026-09-29 14:06 - so the numbers could not change no
 *    matter how many times the Boss hit Refresh, because no request ever asked
 *    Google anything. The 30s poll in StudioContext was re-reading the same
 *    committed bytes and looking like live data.
 *
 * 2. Only the SEO panel fetched live, and only when you opened that tab. So the
 *    dashboard and the SEO panel could disagree with each other - which one you
 *    believed depended entirely on which tab you were looking at.
 *
 * 3. Even the live route could not keep its cache. It wrote through
 *    runtimeStore, which on Vercel writes to a per-instance directory that is
 *    wiped on redeploy AND is not shared between concurrent lambdas. So a cold
 *    start fell back to the committed seed again.
 *
 * So: one function that actually calls Google, a cache that survives a cold
 * start, a TTL so we do not hammer the API on every 30s poll, and an explicit
 * `asOf`/`stale` so a stale answer is never allowed to look current. That last
 * part is the whole point - a number with no timestamp on it is a rumour.
 */
export const OVERVIEW_CACHE_PARTS = ['public', 'analytics', 'overview.json'];
export const OVERVIEW_HISTORY_PARTS = ['public', 'analytics', 'history.json'];
export const DURABLE_KEY = 'analytics-overview';

/**
 * Google rejects / behaves oddly on 'today' for GSC (data lags 2-3 days), and
 * asking for it adds a confusing partial row at the end of the chart. Anchor the
 * window to yesterday so the series is complete.
 */
function windowFor(days) {
  const end = new Date();
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  const fmt = (d) => d.toISOString().slice(0, 10);
  return { startDate: fmt(start), endDate: fmt(end) };
}

function prevPeriod(period, days) {
  const end = new Date(`${period.startDate}T00:00:00Z`);
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  const fmt = (d) => d.toISOString().slice(0, 10);
  return { startDate: fmt(start), endDate: fmt(end) };
}

const num = (r, i) => r?.keys?.[i] ?? r?.[i] ?? '';

/**
 * Fetch everything live. Returns the same shape the SEO panel already expects,
 * so existing consumers keep working.
 */
export async function fetchLiveOverview(days = 30) {
  const period = windowFor(days);
  const st = googleStatus();
  const hasAuth = st.hasServiceAccount || (st.hasClientId && st.hasClientSecret && st.oauthConnected);
  const configured = { google: hasAuth, gsc: !!CONFIG.gscProperty, ga4: !!CONFIG.ga4PropertyId };
  const errors = {};
  const out = {
    configured,
    status: st,
    period,
    googleConfigured: true,
    gsc: null,
    ga4: null,
    errors,
  };

  if (!hasAuth) {
    out.googleConfigured = false;
    out.asOf = null;
    out.stale = true;
    out.staleReason = 'Google is not connected. Use "Connect with Google" on the SEO tab.';
    return out;
  }

  try {
    const prev = prevPeriod(period, days);
    const [totals, queries, pages, countries, devices, prevQueries, dates] = await Promise.all([
      gscQuery({ dimensions: [], ...period, rowLimit: 1 }),
      gscQuery({ dimensions: ['query'], ...period, rowLimit: 25 }),
      gscQuery({ dimensions: ['page'], ...period, rowLimit: 25 }),
      gscQuery({ dimensions: ['country'], ...period, rowLimit: 15 }),
      gscQuery({ dimensions: ['device'], ...period, rowLimit: 5 }),
      gscQuery({ dimensions: ['query'], ...prev, rowLimit: 25 }),
      gscQuery({ dimensions: ['date'], ...period, rowLimit: days }),
    ]);
    const prevByQuery = new Map(prevQueries.map((r) => [String(num(r, 0)).toLowerCase(), r]));
    const deltas = queries.map((r) => {
      const key = String(num(r, 0));
      const p = prevByQuery.get(key.toLowerCase());
      const pos = Math.round(r.position * 10) / 10;
      const prevPos = p ? Math.round(p.position * 10) / 10 : null;
      return {
        key,
        clicks: r.clicks,
        impressions: r.impressions,
        position: pos,
        prevPosition: prevPos,
        positionDelta: prevPos ? Math.round((prevPos - pos) * 10) / 10 : null,
        prevClicks: p?.clicks ?? 0,
        clicksDelta: p ? r.clicks - p.clicks : null,
        prevImpressions: p?.impressions ?? 0,
        impressionsDelta: p ? r.impressions - p.impressions : null,
      };
    });
    out.gsc = {
      totals: { clicks: totals[0]?.clicks ?? 0, impressions: totals[0]?.impressions ?? 0 },
      totalsScope: 'property',
      queries: deltas,
      pages: pages.map((r) => ({ key: num(r, 0), clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
      countries: countries.map((r) => ({ key: num(r, 0), clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
      devices: devices.map((r) => ({ key: num(r, 0), clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
      dates: dates.map((r) => ({ date: num(r, 0), clicks: r.clicks, impressions: r.impressions })),
    };
  } catch (err) {
    errors.gsc = err.message;
  }

  try {
    const [totals, channels, sources, countries, ages, genders] = await Promise.all([
      ga4Report({ dimensions: [], metrics: ['screenPageViews', 'sessions'], ...period, rowLimit: 1 }),
      ga4Report({ dimensions: ['sessionDefaultChannelGroup'], metrics: ['screenPageViews', 'sessions'], ...period, rowLimit: 10 }),
      ga4Report({ dimensions: ['sessionSource', 'sessionMedium'], metrics: ['screenPageViews', 'sessions'], ...period, rowLimit: 15 }),
      ga4Report({ dimensions: ['country'], metrics: ['screenPageViews', 'sessions', 'activeUsers'], ...period, rowLimit: 15 }),
      ga4Report({ dimensions: ['userAgeBracket'], metrics: ['activeUsers'], ...period, rowLimit: 10 }),
      ga4Report({ dimensions: ['userGender'], metrics: ['activeUsers'], ...period, rowLimit: 5 }),
    ]);
    out.ga4 = {
      totals: { views: totals[0]?.metrics[0] ?? 0, sessions: totals[0]?.metrics[1] ?? 0 },
      channels: channels.map((r) => ({ key: r.dims[0], views: r.metrics[0], sessions: r.metrics[1] })),
      sources: sources.map((r) => ({ key: `${r.dims[0]} / ${r.dims[1]}`, views: r.metrics[0], sessions: r.metrics[1] })),
      countries: countries.map((r) => ({ key: r.dims[0], views: r.metrics[0], sessions: r.metrics[1], users: r.metrics[2] })),
      ages: ages.map((r) => ({ key: r.dims[0], users: r.metrics[0] })),
      genders: genders.map((r) => ({ key: r.dims[0], users: r.metrics[0] })),
    };
  } catch (err) {
    errors.ga4 = err.message;
  }

  try {
    const fb = await getSocialToken('facebook');
    if (!fb.token || !fb.pageId) {
      out.facebook = { configured: false };
    } else {
      const [insJson, metaJson] = await Promise.all([
        fetch(`https://graph.facebook.com/v23.0/${fb.pageId}/insights?metric=page_views_total&period=day&limit=${days}&access_token=${encodeURIComponent(fb.token)}`).then((r) => r.json()),
        fetch(`https://graph.facebook.com/v23.0/${fb.pageId}?fields=fan_count,followers_count,name&access_token=${encodeURIComponent(fb.token)}`).then((r) => r.json()),
      ]);
      if (insJson.error) throw new Error(insJson.error.message);
      const series = (insJson.data?.[0]?.values || []).map((v) => ({ date: String(v.end_time || '').slice(0, 10), views: v.value || 0 }));
      out.facebook = {
        configured: true,
        pageId: fb.pageId,
        pageName: metaJson?.name || CONFIG.fbPageName || '',
        followers: metaJson?.followers_count ?? metaJson?.fan_count ?? null,
        viewsTotal: series.reduce((a, s) => a + s.views, 0),
        series,
      };
    }
  } catch (err) {
    errors.facebook = err.message;
    out.facebook = { configured: false };
  }

  return out;
}

function restoreOverview({ data, asOf }) {
  const gsc = data.gsc;
  const dates = gsc?.dates;
  // Older snapshots calculated headline totals from a limited query list.
  const totals = gsc?.totalsScope === 'property' ? gsc.totals : dates?.reduce(
    (sum, day) => ({ clicks: sum.clicks + day.clicks, impressions: sum.impressions + day.impressions }),
    { clicks: 0, impressions: 0 },
  );
  return { ...data, asOf: asOf || data.asOf || null, gsc: gsc ? { ...gsc, totals: totals || null } : gsc };
}

/** Read the newest wrapped overview, then fall back to the committed seed. */
export async function readCachedOverview(days = 30) {
  const fromDurable = await readDurable(DURABLE_KEY);
  const stored = readRuntimeJson(OVERVIEW_CACHE_PARTS, null);
  const snapshots = [fromDurable, stored].filter((item) => item?.days === days && item.data);
  snapshots.sort((a, b) => (Date.parse(b.asOf) || 0) - (Date.parse(a.asOf) || 0));
  if (snapshots[0]) return restoreOverview(snapshots[0]);
  // The committed seed is the bare shape with no wrapper. It is a last resort,
  // never a fresh answer, and it is stamped stale here so it cannot masquerade
  // as live data - which is precisely how it hid on the dashboard for a week.
  if (stored && stored.gsc) {
    return { ...restoreOverview({ data: stored }), asOf: null, stale: true, staleReason: 'Showing the last committed snapshot. Live data has not loaded yet.' };
  }
  return null;
}

/** Persist the overview so it survives a cold start and a redeploy. */
export async function writeCachedOverview(days, data) {
  const payload = { days, asOf: new Date().toISOString(), data };
  try {
    writeRuntimeJson(OVERVIEW_CACHE_PARTS, payload);
  } catch (err) {
    // Loud: a failed cache write is why this data went stale in the first place.
    console.error(`[seoOverview] local cache write FAILED: ${err?.message || err}`);
  }
  await writeDurable(DURABLE_KEY, payload);
  return payload;
}

export function readOverviewHistory() {
  const d = readRuntimeJson(OVERVIEW_HISTORY_PARTS, []);
  return Array.isArray(d) ? d : [];
}

export function writeOverviewHistory(h) {
  writeRuntimeJson(OVERVIEW_HISTORY_PARTS, h.slice(-120));
}

/**
 * The entry point every surface should call.
 *
 * - within the TTL, answer from cache
 * - past the TTL, fetch live
 * - if the live fetch throws, answer from cache but MARK IT STALE - never let a
 *   failed refresh look like a successful one. This is the specific defect being
 *   fixed, so it gets an explicit, tested path rather than a silent fallback.
 */
export async function getOverview({ days = 30, ttlMs = 30 * 60 * 1000, force = false, cacheOnly = false } = {}) {
  const cached = await readCachedOverview(days);

  if (!force && cached && cached.asOf && Date.now() - new Date(cached.asOf).getTime() < ttlMs) {
    return { ...cached, cached: true };
  }

  // A cache-only reader must never trigger a live query. Callers use this for a
  // fast first paint, and turning it into a Google round-trip would defeat that.
  if (cacheOnly && !force) {
    if (cached) return {
      ...cached,
      cached: true,
      stale: true,
      staleReason: cached.staleReason || 'Showing the last successful Google refresh.',
    };
    return {
      googleConfigured: false,
      configured: { google: false, gsc: false, ga4: false },
      gsc: null,
      ga4: null,
      asOf: null,
      stale: true,
      staleReason: 'No cached analytics yet. Live data has not been fetched.',
    };
  }

  if (!refreshes.has(days)) {
    refreshes.set(days, refreshOverview(days, cached).finally(() => refreshes.delete(days)));
  }
  return refreshes.get(days);
}

const refreshes = new Map();

async function refreshOverview(days, cached) {
  try {
    if (cached?.pagespeed || cached?.errors?.pagespeed) await readPageSpeed(cached);
    const live = await fetchLiveOverview(days);
    if (!live.gsc && !live.ga4) {
      throw new Error(live.staleReason || live.errors.gsc || live.errors.ga4 || 'Google returned no analytics');
    }
    const payload = await writeCachedOverview(days, live);
    // Record a position snapshot per day for the history view.
    try {
      const history = readOverviewHistory();
      const today = new Date().toISOString().slice(0, 10);
      const snapshot = {
        date: today,
        period: `${live.period.startDate}..${live.period.endDate}`,
        positions: Object.fromEntries((live.gsc?.queries || []).map((q) => [q.key, q.position])),
      };
      writeOverviewHistory([...history.filter((s) => s.date !== today), snapshot]);
    } catch (err) {
      console.warn(`[seoOverview] history write failed: ${err?.message || err}`);
    }
    return { ...payload.data, asOf: payload.asOf, stale: false, cached: false };
  } catch (err) {
    console.error(`[seoOverview] live fetch failed: ${err?.message || err}`);
    if (cached) {
      return {
        ...cached,
        stale: true,
        staleReason: `Live refresh failed: ${err?.message || err}. These numbers are from the last successful load.`,
      };
    }
    return {
      googleConfigured: false,
      configured: { google: false, gsc: false, ga4: false },
      gsc: null,
      ga4: null,
      errors: { overview: String(err?.message || err) },
      asOf: null,
      stale: true,
      staleReason: `Live refresh failed and no cached data exists: ${err?.message || err}`,
    };
  }
}
