import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { readSchedule } from '@/lib/schedule';
import { readRaw, readBrief } from '@/lib/knowledge';
import { readMarket } from '@/lib/market';
import { readEvents, upcomingEvents } from '@/lib/calendar';
import { socialConnectSummary } from '@/lib/socialAnalytics';

export const dynamic = 'force-dynamic';

export async function GET() {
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
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), 'public', 'analytics', 'alerts.json'), 'utf8');
    const parsed = JSON.parse(raw);
    alerts = Array.isArray(parsed) ? parsed.filter((a) => a.status === 'new') : [];
  } catch {}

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
