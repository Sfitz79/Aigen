import { NextResponse } from 'next/server';
import { readSchedule, primeSchedule } from '@/lib/schedule';
import { readPrices } from '@/lib/suppliers';
import { readCompetitorItems } from '@/lib/competitor';
import { buildFunnel, buildIssueBacklog, buildSupplierIntel, buildPipeline, buildRetention, buildPipelineActivity } from '@/lib/opsData';

export async function GET() {
  await primeSchedule();
  const schedule = readSchedule();
  const suppliers = readPrices();
  const competitorItems = readCompetitorItems();

  // FIXED 2026-10-02. Three changes:
  //  1. Dropped the direct read of public/analytics/overview.json. Nothing in
  //     the codebase writes that file, so it served a 2026-09-29 snapshot as if
  //     it were live - which is how a stale number looks like a real one. GA4 is
  //     configured but the OAuth consent was never completed, so revenue is
  //     reported as unavailable with a reason rather than read from a dead file.
  //  2. pipeline/margin/growth/cash were hardcoded null and are still null, but
  //     now carry the reason they cannot be computed. A null with no explanation
  //     reads as "zero"; a null with a reason reads as "not connected".
  //  3. missedTasks was [] and now comes from the workforce - the one place that
  //     actually knows which jobs are failing.
  const funnel = buildFunnel();
  const backlog = buildIssueBacklog();
  const supplierIntel = buildSupplierIntel();
  const pipeline = buildPipeline();
  const retention = buildRetention();
  const activity = buildPipelineActivity();

  const campaigns = schedule.filter((item) => ['scheduled', 'pending', 'draft'].includes(item.status)).slice(0, 10);
  const competitorIntel = competitorItems.slice(0, 10).map((item) => ({
    brand: item.brand || item.source || 'Competitor',
    signal: item.title || item.signal || item.name || 'Recent competitor activity',
    angle: item.summary || item.description || '',
    impact: item.impact || 'Unrated',
  }));

  const unavailable = [];
  if (!pipeline.available) unavailable.push(`pipeline: ${pipeline.reason}`);
  if (!retention.available) unavailable.push(`retention: ${retention.reason}`);
  unavailable.push('revenue/margin/growth/cash: need Google Analytics, which is configured but never authorised (OAuth consent incomplete), plus an orders feed.');

  const report = {
    week: new Date().toLocaleDateString('en-GB', { week: 'numeric', year: 'numeric' }),
    revenue: null,
    revenueAvailable: false,
    pipeline: null,
    margin: null,
    growth: null,
    cash: null,
    // Why each figure is absent. Without this the Owner Portal shows a row of
    // zeroes that look like a business with no revenue and no margin.
    unavailable,
    summary: [
      `Funnel: ${funnel.total} leads (${funnel.hot} hot, ${funnel.dueFollowups} follow-ups due).`,
      backlog.failing > 0
        ? `${backlog.failing} workforce job(s) failing.`
        : `Workforce healthy - ${backlog.totalJobs} jobs reporting success.`,
      `${activity.ready} outreach items ready, ${activity.sent} sent, ${activity.partnerships} partnerships tracked.`,
      'Financial figures are omitted rather than zeroed - no connected source provides them.',
    ].join(' '),
    priorities: [
      backlog.failing > 0
        ? `Fix ${backlog.failing} failing workforce job(s): ${backlog.items.map((i) => i.id).join(', ')}.`
        : 'No workforce work is failing - keep the pipeline warm.',
      campaigns.length
        ? `Review ${campaigns.length} scheduled or draft campaign items.`
        : 'Create the next campaign from a verified builder configuration.',
      funnel.total === 0
        ? 'No leads in the pipeline - run the leads-sweep job.'
        : `${funnel.total} leads in the pipeline with ${funnel.hot} hot; work the follow-ups due.`,
      supplierIntel.priced < supplierIntel.tracked
        ? `Only ${supplierIntel.priced} of ${supplierIntel.tracked} supplier products carry a verified price - purchasing decisions are unsafe until that improves.`
        : `Supplier price coverage is ${supplierIntel.coverage}% across ${supplierIntel.tracked.toLocaleString('en-GB')} products.`,
    ],
  };

  return NextResponse.json({
    ok: true,
    report,
    funnel: funnel.stages,
    funnelTotal: funnel.total,
    supplierIntel,
    // Was [] - now the real failing-job list.
    missedTasks: backlog.items,
    competitorIntel,
    campaigns,
    // No PC catalogue exists in this app; it lives in the AI Builder. Reported
    // explicitly so the panel can say so instead of rendering an empty table.
    pcCatalog: {
      available: false,
      items: [],
      reason: 'The PC component catalogue lives in the AI Builder (pc-builder) database, which this app does not query.',
    },
  });
}
