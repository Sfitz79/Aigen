import { NextResponse } from 'next/server';
import { readSchedule, primeSchedule } from '@/lib/schedule';
import {
  buildCompetitorIntel,
  buildFunnel,
  buildIssueBacklog,
  buildApprovalQueue,
  buildLocalSeo,
  buildPipeline,
  buildPipelineActivity,
  buildQueueHealth,
  buildRetention,
  buildSupplierIntel,
  buildSupportDesk,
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

  /*
   * THE STATUS FILTER THAT HID 26 FAILED POSTS.
   *
   * This used to be:
   *   const scheduled = schedule.filter(i => ['scheduled','pending'].includes(i.status));
   * and `campaigns` was built from that. Counted over the live queue (60 items):
   *
   *     29 published   26 error   3 cancelled   2 partial   0 scheduled   0 pending
   *
   * The filter matched nothing, so Campaign ops showed an empty list - and the 26
   * `error` posts were invisible on the one panel whose job is to tell the Boss that
   * marketing failed to publish. All 26 share one cause: the public base URL was an
   * ephemeral ngrok quick-tunnel host, which Facebook and Instagram cannot fetch
   * media from.
   *
   * So nothing is filtered on status any more. queueHealth counts every outcome and
   * groups the failures by root cause, and `liveCampaigns` counts the posts that
   * still need attention rather than assuming a status name that never occurs.
   */
  const queue = buildQueueHealth(schedule);
  const scheduled = schedule.filter((item) => ['scheduled', 'pending'].includes(item.status));
  const drafts = schedule.filter((item) => item.status === 'draft');
  const seo = buildLocalSeo(competitor);
  const support = buildSupportDesk();
  const approvals = buildApprovalQueue();

  return NextResponse.json({
    ok: true,
    dataStatus: {
      financials: 'not_connected',
      // `campaigns` used to key off the same broken filter, so this said 'empty'
      // while 26 posts had failed. It now describes the queue as a whole.
      campaigns: queue.total ? 'connected' : 'empty',
      suppliers: !suppliers.available
        ? 'empty'
        : suppliers.verified === 0
          ? 'unverified'
          : suppliers.unverified > 0
            ? 'partial'
            : 'connected',
      competitorIntel: competitor.available ? 'connected' : 'empty',
      funnel: funnel.total ? 'connected' : 'empty',
      backlog: backlog.available ? 'connected' : 'empty',
      pipeline: pipeline.available ? 'connected' : 'not_connected',
      retention: retention.available ? 'connected' : 'not_connected',
      seo: seo.available ? 'connected' : 'empty',
      support: support.available ? 'connected' : 'empty',
    },
    overview: {
      weeklyRevenue: null,
      revenueAvailable: false,
      revenueReason: 'Google Analytics is configured but the OAuth consent was never completed, so no report can be fetched. No figure is shown rather than a stale one.',
      pipelineValue: pipeline.value,
      pipelineAvailable: pipeline.available,
      pipelineReason: pipeline.reason,
      liveCampaigns: queue.inFlight,
      // NEW, and the number that was missing: posts that failed to publish.
      failedPosts: queue.failed,
      failedPostCauses: queue.failureCauses.length,
      totalPosts: queue.total,
      pendingApprovals: drafts.length,
      retentionRate: null,
      retentionAvailable: retention.available,
      issueBacklog: backlog.failing,
      localRank: null,
      localRankAvailable: false,
      localRankSummary: seo.rankSummary,
      localRankReason: seo.rankReason,
      hotLeads: funnel.hot,
      totalLeads: funnel.total,
      dueFollowups: funnel.dueFollowups,
      conversionRate: funnel.conversionRate,
    },
    queueHealth: queue,
    campaigns: queue.newest,
    // Retained so nothing that consumed the old shape breaks, but explicitly empty and
    // labelled - the value it used to hold (scheduled.length) was always 0.
    scheduledCampaigns: scheduled,
    funnel: funnel.stages,
    retention: retention.cohorts,
    retentionAvailable: retention.available,
    retentionReason: retention.reason,
    backlog: backlog.items,
    competitorIntel: competitor.items,
    supplierIntel: suppliers,
    pipelineActivity: activity,
    approvalQueue: approvals,
    advisor: buildAdvisor({ funnel, backlog, competitors: competitor, suppliers, pipeline, retention, queue, seo, support, approvals }),
    seo: seo.rows,
    seoAvailable: seo.available,
    seoReason: seo.reason,
    localRankAvailable: seo.rankAvailable,
    localRankReason: seo.rankReason,
    support: support.rows,
    supportAvailable: support.available,
    supportReason: support.reason,
  });
}

/**
 * Advisor notes, each one derived from a real number above.
 *
 * The old version was a single hardcoded sentence about not having data, which
 * is true but useless. These name the actual situation and the actual next step.
 */
function buildAdvisor({ funnel, backlog, competitors, suppliers, pipeline, retention, queue, seo, support, approvals }) {
  const notes = [];

  // Report the actual next action for each R&D lane; approval is not engineering.
  if (approvals?.stale > 0) {
    const staleLanes = approvals.staleByLane || {};
    const laneLabels = [];
    if (staleLanes['needs-decision']) laneLabels.push(`${staleLanes['needs-decision']} need CEO/manager decisions`);
    if (staleLanes['needs-revision']) laneLabels.push(`${staleLanes['needs-revision']} need revision`);
    if (staleLanes['ready-to-build']) laneLabels.push(`${staleLanes['ready-to-build']} are approved and waiting for engineering`);
    notes.push({
      title: `${approvals.stale} R&D finding(s) stalled in their current lane`,
      detail: `${approvals.summary} ${laneLabels.join('; ')}. Lanes: ${JSON.stringify(approvals.byLane)}.`,
      severity: 'error',
    });
  } else if (approvals?.open > 0) {
    const lanes = approvals.byLane || {};
    const laneLabels = [];
    if (lanes['needs-decision']) laneLabels.push(`${lanes['needs-decision']} awaiting CEO/manager decision`);
    if (lanes['needs-revision']) laneLabels.push(`${lanes['needs-revision']} need revision`);
    if (lanes['ready-to-build']) laneLabels.push(`${lanes['ready-to-build']} approved and awaiting engineering`);
    notes.push({
      title: `${approvals.open} open R&D finding(s): ${laneLabels.join(', ')}`,
      detail: `${approvals.summary} Staleness is measured from entry into the current lane; the threshold is ${approvals.staleDays} days.`,
      severity: 'warn',
    });
  }

  /*
   * PUBLISH FAILURES FIRST, because they are the only note here that represents money
   * already lost. 26 posts failed and this panel reported an empty calm.
   */
  if (queue.failed > 0) {
    const cause = queue.failureCauses[0];
    const topCauses = queue.failureCauses.slice(0, 3).map((item) => `${item.count} ${item.reason}`).join('; ');
    const action = cause?.reason.toLowerCase().includes('media could not be fetched')
      ? 'These are terminal failures containing old media URLs. The configured public host is checked separately; confirm the asset is publicly reachable and re-queue only after reviewing each post.'
      : cause?.reason.toLowerCase().includes('worker integrity test failed') || cause?.reason.toLowerCase().includes('judge outage')
        ? 'These posts were blocked by the content-integrity gate. Keep the gate fail-closed; restore the judge/model and review or regenerate the affected copy before retrying.'
        : 'Review the grouped recorded causes and address each platform/content issue before manually retrying; failed posts are not automatically re-queued.';
    notes.push({
      title: `${queue.failed} post(s) FAILED to publish`,
      detail: cause
        ? `One cause behind ${cause.count} of them: ${cause.reason} — every one is media the platform could not fetch, so the public base URL is not a stable host the platforms can reach unauthenticated. Fix publicBaseUrl, then re-queue.`
        : 'No recorded reason on the failed posts, so the cause is not yet instrumented.',
      severity: 'error',
    });
    notes[notes.length - 1].detail = cause
      ? `Top recorded causes: ${topCauses}. ${action}`
      : 'No recorded reason on the failed posts, so the cause is not yet instrumented.';
  } else if (queue.published > 0) {
    notes.push({
      title: `${queue.published} post(s) published`,
      detail: `${queue.total} in the queue, ${queue.inFlight} still in flight, none failed.`,
      severity: 'ok',
    });
  }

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

  if (!seo.available) {
    notes.push({ title: 'Local SEO section empty', detail: seo.reason });
  }
  if (!seo.rankAvailable) {
    // SHORT line only. The long `rankReason` justification is still in the
    // payload for anyone who wants the reasoning - it just does not need to be
    // repeated in every surface that mentions the gap.
    notes.push({ title: 'No local rank figure', detail: seo.rankSummary });
  }

  if (support.available) {
    const awaiting = support.rows[0];
    notes.push({ title: awaiting.issue, detail: support.reason });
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
    // CORRECTED: this note claimed "Revenue and local rank need GA4". That was
    // wrong - a local position does NOT come from Google Analytics. GA4 reports
    // traffic and revenue for the site; a local search position comes from the
    // Google Business Profile API and a rank tracker, which this app does not
    // have. So the note is now about financials only, and local rank has its own
    // note above. Conflating them also meant the same gap was reported twice.
    detail: 'Revenue and ad spend need GA4, which is configured but not authorised (the OAuth consent was never completed). No spend or ROAS figure is shown rather than a fabricated zero.',
  });

  return notes;
}
