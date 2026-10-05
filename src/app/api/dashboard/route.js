import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { readSchedule, primeSchedule } from '@/lib/schedule';
import { readRaw, readBrief, primeKnowledge } from '@/lib/knowledge';
import { readMarket } from '@/lib/market';
import { readEvents, upcomingEvents, primeCalendar } from '@/lib/calendar';
import { socialConnectSummary } from '@/lib/socialAnalytics';
import { readRuntimeJson } from '@/lib/runtimeStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  // Both stores are durable now. Without prime() they answer from the bundled
  // copies, so this dashboard would show the committed queue and calendar rather
  // than the Boss's live ones - and look perfectly healthy while doing it.
  await Promise.all([primeSchedule(), primeCalendar()]);

  let overview = null;
  try {
    overview = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'analytics', 'overview.json'), 'utf8'));
  } catch {}

  const schedule = readSchedule().sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor));
  const upcoming = schedule.filter((s) => new Date(s.scheduledFor) > new Date() && s.status === 'scheduled').slice(0, 3);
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
    social,
    pendingDrafts,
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
