import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { gscQuery, ga4Report, lastNDays, googleStatus } from '@/lib/google';
import { getPageSpeed } from '@/lib/pagespeed';
import { getSocialToken } from '@/lib/socialAuth';
import { readRuntimeJson, writeRuntimeJson } from '@/lib/runtimeStore';

export const dynamic = 'force-dynamic';

/*
 * The GSC/GA4 cache and its history lived in public/analytics/, which is
 * READ-ONLY on Vercel. Both writes threw EROFS there, so every refresh failed
 * while the route still returned the committed numbers - which is the worst
 * combination available: stale data presented as current, with no error.
 *
 * Routed through runtimeStore. The bundled files remain the SEED and the local
 * write target, so local behaviour and every existing script are unchanged.
 */
const CACHE_PARTS = ['public', 'analytics', 'overview.json'];
const HISTORY_PARTS = ['public', 'analytics', 'history.json'];

function readCache() {
  return readRuntimeJson(CACHE_PARTS, null);
}

function writeCache(data) {
  writeRuntimeJson(CACHE_PARTS, data);
}

function prevPeriod(period, days) {
  const end = new Date(`${period.startDate}T00:00:00Z`);
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  const fmt = (d) => d.toISOString().slice(0, 10);
  return { startDate: fmt(start), endDate: fmt(end) };
}

function readHistory() {
  const d = readRuntimeJson(HISTORY_PARTS, []);
  return Array.isArray(d) ? d : [];
}

function writeHistory(h) {
  writeRuntimeJson(HISTORY_PARTS, h.slice(-120));
}

export async function GET(request) {
  const url = new URL(request.url);
  const days = Math.min(90, Math.max(7, Number(url.searchParams.get('days')) || 30));
  const cacheOnly = url.searchParams.get('cache') === '1';

  if (cacheOnly) {
    const cached = readCache();
    if (cached) return NextResponse.json({ ...cached, cached: true });
  }

  const period = lastNDays(days);
  const st = googleStatus();
  const hasAuth = st.hasServiceAccount || (st.hasClientId && st.hasClientSecret && st.oauthConnected);
  const configured = { google: hasAuth, gsc: !!CONFIG.gscProperty, ga4: !!CONFIG.ga4PropertyId };
  const errors = {};
  const out = { configured, status: st, period, googleConfigured: true, gsc: null, ga4: null, errors };

  try {
    out.pagespeed = await getPageSpeed();
  } catch (err) {
    errors.pagespeed = err.message;
    out.pagespeed = { configured: false, error: err.message };
  }

  if (!hasAuth) {
    out.googleConfigured = false;
    return NextResponse.json(out);
  }

  try {
    const prev = prevPeriod(period, days);
    const [queries, pages, countries, devices, prevQueries, dates] = await Promise.all([
      gscQuery({ dimensions: ['query'], ...period, rowLimit: 25 }),
      gscQuery({ dimensions: ['page'], ...period, rowLimit: 25 }),
      gscQuery({ dimensions: ['country'], ...period, rowLimit: 15 }),
      gscQuery({ dimensions: ['device'], ...period, rowLimit: 5 }),
      gscQuery({ dimensions: ['query'], ...prev, rowLimit: 25 }),
      gscQuery({ dimensions: ['date'], ...period, rowLimit: days }),
    ]);
    const num = (r, i) => r?.keys?.[i] ?? r?.[i] ?? '';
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
    const history = readHistory();
    const today = new Date().toISOString().slice(0, 10);
    const withoutToday = history.filter((s) => s.date !== today);
    const snapshot = {
      date: today,
      period: `${period.startDate}..${period.endDate}`,
      positions: Object.fromEntries(deltas.map((d) => [d.key, d.position])),
    };
    writeHistory([...withoutToday, snapshot]);
    out.gsc = {
      totals: queries.reduce((a, r) => ({ clicks: a.clicks + r.clicks, impressions: a.impressions + r.impressions }), { clicks: 0, impressions: 0 }),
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
    const [channels, sources, countries, ages, genders] = await Promise.all([
      ga4Report({ dimensions: ['sessionDefaultChannelGroup'], metrics: ['screenPageViews', 'sessions'], ...period, rowLimit: 10 }),
      ga4Report({ dimensions: ['sessionSource', 'sessionMedium'], metrics: ['screenPageViews', 'sessions'], ...period, rowLimit: 15 }),
      ga4Report({ dimensions: ['country'], metrics: ['screenPageViews', 'sessions', 'activeUsers'], ...period, rowLimit: 15 }),
      ga4Report({ dimensions: ['userAgeBracket'], metrics: ['activeUsers'], ...period, rowLimit: 10 }),
      ga4Report({ dimensions: ['userGender'], metrics: ['activeUsers'], ...period, rowLimit: 5 }),
    ]);
    const totals = channels.reduce((a, r) => ({ views: a.views + r.metrics[0], sessions: a.sessions + r.metrics[1] }), { views: 0, sessions: 0 });
    out.ga4 = {
      totals,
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
      const insRes = fetch(`https://graph.facebook.com/v23.0/${fb.pageId}/insights?metric=page_views_total&period=day&limit=${days}&access_token=${encodeURIComponent(fb.token)}`);
      const metaRes = fetch(`https://graph.facebook.com/v23.0/${fb.pageId}?fields=fan_count,followers_count,name&access_token=${encodeURIComponent(fb.token)}`);
      const [insJson, metaJson] = await Promise.all([insRes.then((r) => r.json()), metaRes.then((r) => r.json())]);
      if (insJson.error) throw new Error(insJson.error.message);
      const series = (insJson.data?.[0]?.values || []).map((v) => ({ date: String(v.end_time || '').slice(0, 10), views: v.value || 0 }));
      out.facebook = {
        configured: true,
        pageId: fb.pageId,
        pageName: metaJson.name || CONFIG.fbPageName || '',
        followers: metaJson.followers_count ?? metaJson.fan_count ?? null,
        viewsTotal: series.reduce((a, s) => a + s.views, 0),
        series,
      };
    }
  } catch (err) {
    errors.facebook = err.message;
    out.facebook = { configured: false };
  }

  writeCache(out);
  return NextResponse.json({ ...out, cached: false });
}
