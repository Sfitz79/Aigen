import { after, NextResponse } from 'next/server';
import { readSchedule, primeSchedule } from '@/lib/schedule';
import { readRaw, readBrief, primeKnowledge } from '@/lib/knowledge';
import { readMarket } from '@/lib/market';
import { readEvents, upcomingEvents, primeCalendar } from '@/lib/calendar';
import { socialConnectSummary } from '@/lib/socialAnalytics';
import { readRuntimeJson } from '@/lib/runtimeStore';
import { getOverview } from '@/lib/seoOverview';
import { pageSpeedDue, readPageSpeed, refreshPageSpeed } from '@/lib/pagespeed';

export const dynamic = 'force-dynamic';

const ANALYTICS_TTL_MS = 6 * 60 * 60 * 1000;
const refreshAttempts = new Map();

export async function GET(request) {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  // Both stores are durable now. Without prime() they answer from the bundled
  // copies, so this dashboard would show the committed queue and calendar rather
  // than the Boss's live ones - and look perfectly healthy while doing it.
  await Promise.all([primeSchedule(), primeCalendar()]);

  /*
   * WAS: fs.readFileSync('public/analytics/overview.json').
   *
   * That read a COMMITTED FILE, so the dashboard could never change: the numbers
   * were whatever was in git, and no amount of refreshing would move them. It
   * also disagreed with the SEO tab, which did fetch live - so two screens in the
   * same app showed two different truths. getOverview() is now the single source,
   * shared with the SEO panel. Polls return the cache immediately and schedule
   * stale analytics for refresh after responding. The dashboard button can force it.
   */
  const days = Math.min(90, Math.max(7, Number(new URL(request.url).searchParams.get('days')) || 30));
  let overview = null;
  let overviewError = '';
  try {
    const force = new URL(request.url).searchParams.get('refresh') === '1';
    overview = await getOverview({ days, force, cacheOnly: !force, ttlMs: ANALYTICS_TTL_MS });
    if (!force && overview.stale && Date.now() - (refreshAttempts.get(days) || 0) >= 5 * 60 * 1000) {
      refreshAttempts.set(days, Date.now());
      after(() => getOverview({ days, ttlMs: ANALYTICS_TTL_MS }));
    }
  } catch (err) {
    overviewError = String(err?.message || err);
  }

  const pagespeed = await readPageSpeed(overview);
  if (pageSpeedDue(pagespeed)) after(() => refreshPageSpeed(pagespeed));
  const schedule = readSchedule().sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor));
  const upcoming = schedule.filter((s) => new Date(s.scheduledFor) > new Date() && s.status === 'scheduled').slice(0, 3);
  const recentPosts = [...schedule]
    .sort((a, b) => new Date(b.updatedAt || b.publishedAt || b.createdAt || b.scheduledFor || 0) - new Date(a.updatedAt || a.publishedAt || a.createdAt || a.scheduledFor || 0))
    .slice(0, 5)
    .map((s) => ({
      id: s.id,
      title: String(s.title || s.message || 'Untitled post').trim().slice(0, 140),
      status: String(s.status || 'unknown'),
      scheduledFor: s.scheduledFor || null,
      updatedAt: s.updatedAt || s.publishedAt || s.createdAt || null,
      platforms: Array.isArray(s.platforms) ? s.platforms.map((p) => typeof p === 'string' ? p : p?.id || p?.name).filter(Boolean) : [],
    }));
  const brief = readBrief();
  const market = readMarket();
  const pendingDrafts = schedule.filter((s) => s.status === 'draft').length;

  let alerts = [];
  {
    // readRuntimeJson, not a direct read of the bundled file: /api/alerts writes
    // through runtimeStore, so a direct read here would miss every alert the Boss
    // has dismissed or that a scan has added since the last cold start, while
    // looking like it had loaded.
    const parsed = readRuntimeJson(['public', 'analytics', 'alerts.json'], []);
    alerts = Array.isArray(parsed) ? parsed.filter((a) => a.status === 'new') : [];
  }

  let social = null;
  try {
    social = socialConnectSummary();
  } catch {}

  return NextResponse.json({
    gsc: overview?.gsc?.totals || null,
    queries: overview?.gsc?.queries || [],
    ga4: overview?.ga4?.totals || null,
    sources: overview?.ga4?.sources || [],
    gscDates: overview?.gsc?.dates || [],
    gscPages: overview?.gsc?.pages || [],
    ga4Channels: overview?.ga4?.channels || [],
    pagespeed,
    // Freshness is part of the payload, not an afterthought. A number with no
    // timestamp on it is a rumour.
    freshness: {
      asOf: overview?.asOf || null,
      stale: !!overview?.stale,
      staleReason: overview?.staleReason || (overviewError ? overviewError : null),
      period: overview?.period || null,
      errors: { gsc: overview?.errors?.gsc, ga4: overview?.errors?.ga4 },
      googleConfigured: overview?.googleConfigured ?? false,
    },
    social,
    pendingDrafts,
    recentPosts,
    openAlerts: alerts.length,
    recentAlerts: alerts.slice(0, 3).map((a) => ({ id: a.id, title: a.title, label: a.label, createdAt: a.createdAt })),
    upcomingEvents: upcomingEvents(90).slice(0, 3).map((e) => ({ name: e.name, start: new Date(e.start).toISOString(), type: e.type, daysUntil: e.daysUntil })),
    nextPosts: upcoming.map((s) => ({ id: s.id, title: s.title, scheduledFor: s.scheduledFor, platforms: s.platforms })),
    knowledge: {
      hasBrief: !!brief,
      rawCount: readRaw().length,
      generatedAt: brief?.createdAt || null,
    },
    market: {
      itemCount: (market.items || []).length,
      briefAt: market.brief?.createdAt || null,
    },
  });
}
