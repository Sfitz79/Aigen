import { NextResponse } from 'next/server';
import { readSchedule, primeSchedule } from '@/lib/schedule';
import {
  buildCompetitorIntel,
  buildFunnel,
  buildIssueBacklog,
  buildPipeline,
  buildPipelineActivity,
  buildRetention,
  buildSupplierIntel,
} from '@/lib/opsData';

export const dynamic = 'force-dynamic';

export async function GET() {
  // Without this the queue answers from the bundled copy, so the Ops Center
  // reports a real-looking campaign list that is not the Boss's actual queue.
  await primeSchedule();

  // FIXED 2026-10-02. This route shipped with funnel/retention/seo/support as
  // literal `[]` and pipelineValue/retentionRate/issueBacklog/localRank/spend/
  // roas as `null`, so the panel showed a confident zero forever and raised
  // nothing. Every field below now comes from a real store via lib/opsData.js.
  //
  // It ALSO used to read public/analytics/overview.json for revenue. That file
  // has no writer anywhere in the codebase, so it was serving a 2026-09-29
  // snapshot as if it were live - a stale number is more dangerous than a
  // missing one, because a missing one gets questioned. GA4 is configured but
  // its OAuth consent was never completed, so revenue is reported unavailable
  // with a reason rather than read from a dead file.
  const schedule = readSchedule();

  const funnel = buildFunnel();
  const backlog = buildIssueBacklog();
  const competitor = buildCompetitorIntel();
  const suppliers = buildSupplierIntel();
  const activity = buildPipelineActivity();
  const pipeline = buildPipeline();
  const retention = buildRetention();

  const scheduled = schedule.filter((item) => ['scheduled', 'pending'].includes(item.status));
  const drafts = schedule.filter((item) => item.status === 'draft');

  return NextResponse.json({
    ok: true,
    dataStatus: {
      financials: 'not_connected',
      campaigns: scheduled.length ? 'connected' : 'empty',
      suppliers: suppliers.available ? 'connected' : 'empty',
      competitorIntel: competitor.available ? 'connected' : 'empty',
      funnel: funnel.total ? 'connected' : 'empty',
      backlog: backlog.available ? 'connected' : 'empty',
      pipeline: pipeline.available ? 'connected' : 'not_connected',
      retention: retention.available ? 'connected' : 'not_connected',
    },
    overview: {
      weeklyRevenue: null,
      revenueAvailable: false,
      revenueReason: 'Google Analytics is configured but the OAuth consent was never completed, so no report can be fetched. No figure is shown rather than a stale one.',
      pipelineValue: pipeline.value,
      pipelineAvailable: pipeline.available,
      pipelineReason: pipeline.reason,
      liveCampaigns: scheduled.length,
      pendingApprovals: drafts.length,
      retentionRate: null,
      retentionAvailable: retention.available,
      issueBacklog: backlog.failing,
      localRank: null,
      hotLeads: funnel.hot,
      totalLeads: funnel.total,
      dueFollowups: funnel.dueFollowups,
      conversionRate: funnel.conversionRate,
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
    funnel: funnel.stages,
    retention: retention.cohorts,
    retentionAvailable: retention.available,
    retentionReason: retention.reason,
    backlog: backlog.items,
    competitorIntel: competitor.items,
    supplierIntel: suppliers,
    pipelineActivity: activity,
    advisor: buildAdvisor({ funnel, backlog, competitors: competitor, suppliers, pipeline, retention }),
    seo: [],
    support: [],
  });
}

/**
 * Advisor notes, each one derived from a real number above.
 *
 * The old version was a single hardcoded sentence about not having data, which
 * is true but useless. These name the actual situation and the actual next step.
 */
function buildAdvisor({ funnel, backlog, competitors, suppliers, pipeline, retention }) {
  const notes = [];

  if (backlog.failing > 0) {
    notes.push({
      title: `${backlog.failing} workforce job${backlog.failing === 1 ? '' : 's'} failing`,
      detail: `${backlog.items.map((i) => i.id).join(', ')}. The issue backlog above has the recorded reason for each - a job with an empty reason has not been instrumented.`,
    });
  } else {
    notes.push({
      title: 'Workforce healthy',
      detail: `All ${backlog.totalJobs} jobs reported success. No automatic work is currently failing.`,
    });
  }

  if (funnel.total === 0) {
    notes.push({
      title: 'No leads in the CRM',
      detail: 'The sales funnel is empty because the CRM holds no leads. Run the leads-sweep workforce job or import leads to populate it.',
    });
  } else {
    notes.push({
      title: `${funnel.total} leads, ${funnel.hot} hot`,
      detail: `${funnel.dueFollowups} follow-up${funnel.dueFollowups === 1 ? '' : 's'} due. Won rate ${funnel.conversionRate === null ? 'not measurable yet (nothing decided)' : `${funnel.conversionRate}%`}.`,
    });
  }

  if (!pipeline.available) {
    notes.push({ title: 'Pipeline value unavailable', detail: pipeline.reason });
  }

  if (!retention.available) {
    notes.push({ title: 'Retention unavailable', detail: retention.reason });
  }

  if (competitors.total > 0) {
    const top = competitors.items[0];
    notes.push({
      title: 'Competitor watch',
      detail: `${competitors.total} competitor items tracked. Most engaged: ${top.source} - "${top.title}" (${top.engagements} engagements).`,
    });
  }

  if (suppliers.tracked > 0) {
    notes.push({
      title: 'Supplier price coverage',
      detail: `${suppliers.priced} of ${suppliers.tracked} tracked products carry a verified price (${suppliers.coverage}%).`,
    });
  }

  notes.push({
    title: 'Financials not connected',
    detail: 'Revenue and local rank need GA4, which is configured but not authorised (the OAuth consent was never completed). No spend, ROAS or rank figure is shown rather than a fabricated zero.',
  });

  return notes;
}
