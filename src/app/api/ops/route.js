import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { readSchedule } from '@/lib/schedule';
import { readPrices } from '@/lib/suppliers';
import { readCompetitorItems } from '@/lib/competitor';

export const dynamic = 'force-dynamic';

export async function GET() {
  const schedule = readSchedule();
  const suppliers = readPrices();
  const competitorItems = readCompetitorItems();
  let analytics = {};
  try {
    analytics = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'analytics', 'overview.json'), 'utf8'));
  } catch {}

  const scheduled = schedule.filter((item) => ['scheduled', 'pending'].includes(item.status));
  const drafts = schedule.filter((item) => item.status === 'draft');
  const revenue = analytics?.ga4?.totals?.revenue ?? null;

  return NextResponse.json({
    ok: true,
    dataStatus: {
      financials: revenue === null ? 'not_connected' : 'connected',
      campaigns: scheduled.length ? 'connected' : 'empty',
      suppliers: suppliers.length ? 'connected' : 'empty',
      competitorIntel: competitorItems.length ? 'connected' : 'empty',
    },
    overview: {
      weeklyRevenue: revenue,
      pipelineValue: null,
      liveCampaigns: scheduled.length,
      pendingApprovals: drafts.length,
      retentionRate: null,
      issueBacklog: null,
      localRank: null,
    },
    campaigns: scheduled.slice(0, 10).map((item) => ({
      name: item.title || 'Untitled campaign',
      channel: Array.isArray(item.platforms) ? item.platforms.join(' + ') : 'Unspecified',
      spend: null,
      roas: null,
      status: item.status,
      nextAction: 'Review the campaign brief and connected channel before publishing.',
      scheduledFor: item.scheduledFor || null,
    })),
    funnel: [],
    retention: [],
    advisor: [{
      title: 'Data integrity',
      detail: 'No sample revenue, ROAS, retention, ranking, support or customer values are displayed. Connect the relevant live systems to populate these panels.',
    }],
    seo: [],
    support: [],
  });
}
