import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

const OVERVIEW_FILE = path.join(process.cwd(), 'public', 'analytics', 'overview.json');

export async function GET(request) {
  const url = new URL(request.url);
  const days = Number(url.searchParams.get('days')) || 7;
  let overview = null;
  try {
    overview = JSON.parse(fs.readFileSync(OVERVIEW_FILE, 'utf8'));
  } catch {}
  if (!overview) return NextResponse.json({ error: 'No overview cache yet — open Overview first.' }, { status: 400 });

  const gsc = overview.gsc || {};
  const ga4 = overview.ga4 || {};
  const queries = (gsc.queries || []).slice(0, 8);
  const digest = {
    generatedAt: new Date().toISOString(),
    days,
    headline: gsc.totals
      ? `${gsc.totals.clicks} clicks and ${gsc.totals.impressions} impressions this period.`
      : 'No search data available this period.',
    best: queries.filter((q) => q.position <= 5).map((q) => q.key),
    winners: queries.filter((q) => q.clicksDelta > 0).sort((a, b) => b.clicksDelta - a.clicksDelta).slice(0, 3).map((q) => ({ query: q.key, clicks: q.clicks, delta: q.clicksDelta })),
    losers: queries.filter((q) => q.clicksDelta < 0).sort((a, b) => a.clicksDelta - b.clicksDelta).slice(0, 3).map((q) => ({ query: q.key, clicks: q.clicks, delta: q.clicksDelta })),
    topSources: (ga4.sources || []).slice(0, 5).map((s) => ({ source: s.key, sessions: s.sessions })),
  };
  digest.summary = `${digest.winners.length ? `Winners: ${digest.winners.map((w) => w.query).join(', ')}. ` : ''}${digest.losers.length ? `Losers: ${digest.losers.map((l) => l.query).join(', ')}. ` : ''}${digest.topSources.length ? `Top traffic: ${digest.topSources[0].source}.` : ''}`;
  return NextResponse.json(digest);
}
