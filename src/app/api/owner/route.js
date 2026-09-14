import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { readSchedule } from '@/lib/schedule';
import { readPrices } from '@/lib/suppliers';
import { readCompetitorItems } from '@/lib/competitor';

export async function GET() {
  const schedule = readSchedule();
  const suppliers = readPrices();
  const competitorItems = readCompetitorItems();
  let analytics = {};
  try { analytics = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'analytics', 'overview.json'), 'utf8')); } catch {}
  const campaigns = schedule.filter((item) => ['scheduled', 'pending', 'draft'].includes(item.status)).slice(0, 10);
  const competitorIntel = competitorItems.slice(0, 10).map((item) => ({
    brand: item.brand || item.source || 'Competitor',
    signal: item.title || item.signal || item.name || 'Recent competitor activity',
    angle: item.summary || item.description || '',
    impact: item.impact || 'Unrated',
  }));
  const report = {
    week: new Date().toLocaleDateString('en-GB', { week: 'numeric', year: 'numeric' }),
    revenue: analytics?.ga4?.totals?.revenue ?? null,
    pipeline: null,
    margin: null,
    growth: null,
    cash: null,
    summary: 'Live figures are shown only when connected analytics or operational records provide them. No sample financial values are used.',
    priorities: [
      campaigns.length ? `Review ${campaigns.length} scheduled or draft campaign items.` : 'Create the next campaign from a verified builder configuration.',
      suppliers.length ? `Review current supplier coverage across ${suppliers.length.toLocaleString('en-GB')} imported product records.` : 'Connect a supplier feed before making purchasing decisions.',
      competitorIntel.length ? 'Review the latest imported competitor signals before changing positioning.' : 'Run a competitor fetch before changing positioning.',
    ],
  };

  return NextResponse.json({
    ok: true,
    report,
    missedTasks: [],
    competitorIntel,
    campaigns,
    pcCatalog: [],
  });
}
