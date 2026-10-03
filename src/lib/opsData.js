/**
 * Real data sources for the Ops Centre, with no Google dependency.
 *
 * WHY (2026-10-02): /api/ops shipped with funnel/retention/seo/support literally
 * written as `[]` and pipelineValue/retentionRate/issueBacklog/localRank/spend/
 * roas as `null`. The panel rendered a healthy-looking zero forever and raised
 * nothing, because an empty array is a perfectly valid response.
 *
 * The Boss chose option C: leave GA4 dark and build the panels from sources that
 * already exist. So every field below is derived from a real store, and anything
 * genuinely unavailable is reported as UNAVAILABLE WITH A REASON rather than as
 * a silent null.
 *
 * THE RULE: never invent a number. If there is no source, say so in `dataStatus`
 * so the UI can show "not connected" instead of a zero that reads like a fact.
 * A fabricated £0 pipeline is worse than an empty panel, because a zero is
 * believed.
 */
import { readLeads as readCrmLeads, getLeadStats } from './crm';
import { readLeads, leadsSummary } from './leads';
import { readOutreachState } from './outreach';
import { readPartnerships } from './partnerships';
import { readPrices } from './suppliers';
import { readCompetitorItems } from './competitor';
import { readWorkforceState } from './workforce';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Sales funnel from real CRM lead statuses.
 *
 * TWO LEAD STORES EXIST, and picking the wrong one silently empties this panel:
 *   lib/crm.js   readLeads() -> durable store, currently 0 rows
 *   lib/leads.js readLeads() -> the CSV pipeline the leads-sweep job writes
 *                    currently 39 rows (20 new, 19 staged)
 * MEASURED 2026-10-02: this function originally used the crm.js store and
 * reported 1 stage from 39 real leads. So it reads the LEADS store - the one the
 * workforce actually populates - and falls back to the CRM store only if that
 * yields nothing.
 */
export function buildFunnel() {
  const rows = leadsSummary();

  let stats = null;
  try {
    const csvLeads = (readLeads()?.leads || []).map((r) => (r && r.get ? r : r));
    const list = Array.isArray(csvLeads) ? csvLeads : [];
    stats = list.length ? getLeadStats(list) : getLeadStats(readCrmLeads() || []);
  } catch {
    stats = null;
  }

  const byStatus = rows.byStatus || {};
  const stage = (label, statuses) => ({
    label,
    count: statuses.reduce((n, s) => n + num(byStatus[s]), 0),
  });

  // 'staged' is a real status in the pipeline (19 of 39 leads). Omitting it made
  // the stages sum to less than the total, which is how a funnel stops agreeing
  // with itself.
  const stages = [
    stage('New', ['new']),
    stage('Staged', ['staged']),
    stage('Contacted', ['contacted']),
    stage('Quoted', ['quoted']),
    stage('Follow-up', ['follow_up', 'followup']),
    stage('Won', ['won']),
    stage('Lost', ['lost', 'closed']),
  ].filter((s) => s.count > 0 || s.label === 'New');

  return {
    stages,
    total: num(rows.total),
    hot: num(rows.hotLeads),
    junk: num(rows.junk),
    dueFollowups: Array.isArray(rows.dueFollowups) ? rows.dueFollowups.length : 0,
    conversionRate: (() => {
      const won = num(byStatus.won);
      const decided = won + num(byStatus.lost) + num(byStatus.closed);
      return decided > 0 ? Number(((won / decided) * 100).toFixed(1)) : null;
    })(),
    source: 'leads-csv (leads.js)',
    sourceNote: 'The crm.js durable store is a separate, currently empty, lead list. This panel reports the CSV pipeline the leads-sweep job actually populates.',
    stats: stats && typeof stats === 'object' ? stats : null,
  };
}

/**
 * Pipeline VALUE.
 *
 * There is no order table in aigen - orders live in pc-builder (Laravel +
 * Neon), which aigen does not query. So pipeline value cannot be computed here
 * and is reported unavailable with the reason, rather than as £0.00. A £0
 * pipeline reads as "we have no sales"; "not connected" reads as "we can't see".
 * Those are different and only one of them is true.
 */
export function buildPipeline() {
  return {
    value: null,
    currency: 'GBP',
    available: false,
    reason:
      'Order data lives in the AI Builder (pc-builder) database, which this app does not query. Needs an orders feed before a pipeline value can be real.',
  };
}

/**
 * Retention.
 *
 * Genuinely unavailable: there is no customer, subscription or cohort history
 * anywhere in aigen. Software licences are issued by the optimiser checkout and
 * validated one machine-id at a time; there is no record of who came back.
 * Reported unavailable with the reason.
 */
export function buildRetention() {
  return {
    available: false,
    cohorts: [],
    reason:
      'No customer or subscription history exists in this app. Retention needs a licence/customer store with repeat-purchase data.',
  };
}

/**
 * Issue backlog from the workforce.
 *
 * This one is real and already live: jobs that errored, plus jobs with a stale
 * last-run. It is the most actionable number in the whole Ops Centre.
 */
export function buildIssueBacklog() {
  let st = {};
  try { st = readWorkforceState() || {}; } catch { st = {}; }
  const jobs = st.jobs && typeof st.jobs === 'object' ? st.jobs : {};
  const entries = Object.entries(jobs).map(([id, j]) => ({ id, ...(j || {}) }));

  const failed = entries.filter((j) => j.status === 'error');
  const staleCut = Date.now() - 24 * 60 * 60 * 1000;
  const stale = entries.filter((j) => {
    const t = Number(j.lastRunAtMs || 0);
    return t > 0 && t < staleCut;
  });

  return {
    available: true,
    source: 'workforce',
    failing: failed.length,
    stale: stale.length,
    totalJobs: entries.length,
    items: failed.map((j) => ({
      id: j.id,
      name: j.name || j.id,
      dept: j.dept || null,
      note: j.lastNote || j.lastResult?.error || 'No reason recorded.',
      lastRunAt: j.lastRunAt || null,
    })),
  };
}

/** Competitor intel, which already works - kept so the panel can show it. */
export function buildCompetitorIntel() {
  let items = [];
  try { items = readCompetitorItems() || []; } catch { items = []; }
  const eng = (it) => num(it.reactions) + num(it.comments) + num(it.shares);
  const top = items.slice().sort((a, b) => eng(b) - eng(a)).slice(0, 8);
  return {
    available: items.length > 0,
    source: 'competitor',
    total: items.length,
    items: top.map((it) => ({
      source: it.source || 'unknown',
      title: String(it.title || '').slice(0, 120),
      engagements: eng(it),
      url: it.url || null,
    })),
  };
}

/**
 * Supplier price coverage - and this measures EVIDENCE, not the presence of a
 * number.
 *
 * FIXED 2026-10-02. The original version reported:
 *   priced = rows.filter(p => Number(p.price) > 0).length
 * and printed "17628/17628 priced, coverage 100%".
 *
 * MEASURED on the real data:
 *   total rows                    17,628
 *   rows with a price value       17,628   <- what I was counting
 *   rows with price_checked_at        0   <- what actually matters
 *
 * Every row carries a scraped price. NOT ONE carries evidence of when it was
 * checked. Reporting 100% coverage told the Boss the catalogue was safe to make
 * purchasing decisions from, when the truth is that no price has been verified
 * at all. A number that renders as a confident fact while meaning nothing is the
 * single most damaging shape a dashboard can have - worse than an empty panel,
 * because an empty panel gets questioned.
 *
 * So coverage now counts rows whose price has a verification stamp, and reports
 * the unverified remainder explicitly rather than folding it into the headline.
 */
export function buildSupplierIntel() {
  let prices = [];
  try { prices = readPrices() || []; } catch { prices = []; }

  const hasPrice = (p) => Number(p.price) > 0;
  // Accept either snake_case or camelCase so a future writer cannot silently
  // make coverage read 0% again by choosing the other spelling.
  const verifiedStamp = (p) => !!(p.price_checked_at || p.priceCheckedAt || p.checked_at || p.checkedAt);

  const priced = prices.filter(hasPrice);
  const verified = priced.filter(verifiedStamp);
  const unverified = priced.length - verified.length;

  const pct = (n) => (priced.length ? Number(((n / priced.length) * 100).toFixed(1)) : 0);

  return {
    available: prices.length > 0,
    source: 'suppliers',
    tracked: prices.length,
    priced: priced.length,

    // Headline is now the honest number: verified, not merely present.
    verified: verified.length,
    coverage: pct(verified.length),
    unverified,
    unverifiedPct: pct(unverified),

    // Why this matters, stated where the panel can show it.
    verdict: verified.length === 0
      ? 'NO price in this catalogue has a verification stamp. Every figure is a scraped value of unknown age - do not make purchasing or margin decisions from it.'
      : unverified > 0
        ? `${unverified} of ${priced.length} prices carry no verification stamp and may be stale.`
        : 'All prices carry a verification stamp.',

    // Kept so the old field name cannot be silently reused for the wrong thing.
    hasPriceValueOnly: priced.length,
  };
}

/** Outreach + partnerships, both real stores. */
export function buildPipelineActivity() {
  let outreach = {};
  let partnerships = [];
  try { outreach = readOutreachState() || {}; } catch { outreach = {}; }
  try { partnerships = readPartnerships() || []; } catch { partnerships = []; }
  const items = Array.isArray(outreach.items) ? outreach.items : [];
  return {
    source: 'outreach+partnerships',
    ready: items.filter((i) => i?.status === 'ready').length,
    sent: items.filter((i) => i?.status === 'sent').length,
    partnerships: Array.isArray(partnerships) ? partnerships.length : 0,
    lastSendAt: outreach.lastSendAt || null,
  };
}