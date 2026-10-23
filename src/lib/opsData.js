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
import { readLeads as readCrmLeads, getLeadStats } from './crm.js';
import { readLeads, leadsSummary } from './leads.js';
import { readOutreachState } from './outreach.js';
import { readPartnerships } from './partnerships.js';
import { readPrices } from './suppliers.js';
import { readCompetitorItems } from './competitor.js';
import { readWorkforceState } from './workforce.js';
import { readJson } from './content.js';
import { seniorApprovalQueue } from './rdScout.js';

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
/**
 * THE R&D / SENIOR-APPROVAL QUEUE, surfaced on the COO panel.
 *
 * The Boss reported findings "sitting stagnant/stale, incomplete". They were invisible
 * from the Automation panel because nothing read them there - the R&D store had its own
 * panel and no cross-link, so a queue growing by 36 items read as business as usual.
 * A stalled queue that only the panel's author can see is not a queue.
 */
export function buildApprovalQueue() {
  try {
    return seniorApprovalQueue();
  } catch (e) {
    return {
      available: false,
      open: 0,
      stale: 0,
      total: 0,
      items: [],
      summary: `Could not read the R&D queue: ${String(e?.message || e).slice(0, 120)}`,
      reason: String(e?.message || e).slice(0, 200),
    };
  }
}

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

/**
 * PUBLISH QUEUE HEALTH - what the Automation panel was hiding.
 *
 * MEASURED 2026-10-08. The ops route built its campaign list with
 * `schedule.filter(item => ['scheduled','pending'].includes(item.status))`. The real
 * queue vocabulary, counted over 60 items, is:
 *
 *     29  published
 *     26  error
 *      3  cancelled
 *      2  partial
 *      0  scheduled
 *      0  pending
 *
 * So the filter matched nothing and the panel showed "0 campaigns" - while 26 posts
 * sat in `error`. Every one of them is the same failure: Facebook and Instagram could
 * not fetch the media, because the public base URL was an ephemeral
 * `*.ngrok-free.dev` quick-tunnel host rather than a stable domain the platforms can
 * reach unauthenticated. That is 26 marketing posts that failed to publish, and the
 * COO panel reported an empty calm.
 *
 * Nothing here is filtered on status any more. Terminal outcomes are counted, failures
 * are listed with their real reason, and the only thing trimmed is display length.
 */
export function buildQueueHealth(schedule = []) {
  const items = Array.isArray(schedule) ? schedule : [];
  const counts = {};
  for (const it of items) counts[it?.status || '(missing)'] = (counts[it?.status || '(missing)'] || 0) + 1;

  const failed = items.filter((i) => i?.status === 'error' || i?.status === 'failed');
  const inFlight = items.filter((i) => ['pending', 'scheduled'].includes(String(i?.status)));

  // Group the failure reasons so the operator sees ONE cause, not 26 copies of it.
  const reasons = new Map();
  for (const f of failed) {
    const raw = String(f?.error || f?.lastError || '').trim();
    // The raw text embeds a per-post file name, which would make every row unique and
    // hide the pattern. Strip the volatile parts before grouping.
    const key = (raw
      .replace(/https?:\/\/\S+/g, '<url>')
      .replace(/\d+/g, 'N')
      .trim() || '(no recorded reason)').slice(0, 220);
    if (!reasons.has(key)) reasons.set(key, []);
    reasons.get(key).push(f);
  }

  return {
    total: items.length,
    counts,
    failed: failed.length,
    inFlight: inFlight.length,
    published: counts.published || 0,
    // The distinct root causes, largest first. This is the number that matters: one
    // fixable cause behind 26 failures.
    failureCauses: [...reasons.entries()]
      .map(([reason, rows]) => ({ reason, count: rows.length, exampleId: rows[0]?.id || null }))
      .sort((a, b) => b.count - a.count),
    newest: [...items]
      .sort((a, b) => String(b?.updatedAt || b?.createdAt || b?.scheduledFor || '').localeCompare(String(a?.updatedAt || a?.createdAt || a?.scheduledFor || '')))
      .slice(0, 12)
      .map((it) => ({
        id: it?.id || null,
        name: it?.title || it?.message?.slice(0, 60) || 'Untitled post',
        channel: Array.isArray(it?.platforms) ? it.platforms.join(' + ') : 'Unspecified',
        status: it?.status || '(missing)',
        scheduledFor: it?.scheduledFor || null,
        error: it?.error ? String(it.error).slice(0, 300) : null,
      })),
  };
}

/**
 * LOCAL SEO & GBP.
 *
 * This section was returned as a literal `[]` in the ops route, so it could never
 * have shown anything. It is now built from real competitor state.
 *
 * RETRACTION, measured 2026-10-17: the previous comment here claimed the SEO domain
 * watchlist "held 13 tracked competitors". It never did - `seo-domains.json` did not
 * exist in the deployed container at all, which is why this section rendered empty
 * while the panel read healthy. What DOES exist is the competitor scout store
 * (pcb-competitor-scout.json): 23 research runs, 14 records, 11 distinct hosts, every
 * one carrying a real researched URL. So the watchlist is seeded from that (traceable
 * to a record id) and this section falls back to it whenever the watchlist is empty,
 * which means a missing store can never silently blank the panel again.
 *
 * GBP rank itself stays unavailable rather than invented: there is no Google Business
 * Profile API connection and no rank tracker, so any "position 3" figure would be a
 * fabrication. The reason travels with the section.
 */
export function buildLocalSeo(competitor) {
  let domains = [];
  try { domains = readJson('seo-domains.json', []); } catch { domains = []; }
  if (!Array.isArray(domains) || !domains.length) {
    // FALLBACK, announced in the response itself so nobody reads the empty section
    // as "we have no competitors". These are researched records, not a guess.
    try {
      const scout = readJson('pcb-competitor-scout.json', {});
      const records = Array.isArray(scout?.records) ? scout.records : [];
      const seen = new Set();
      for (const r of records) {
        const url = String(r?.url || '');
        if (!/^https?:\/\//.test(url)) continue;
        let host = '';
        try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { continue; }
        if (!host || seen.has(host)) continue;
        seen.add(host);
        domains.push({ domain: host, name: r.name || host, url, source: 'competitor-scout', recordId: r.id || null });
      }
    } catch { /* no scout store either: the section says so below */ }
  }
  const list = Array.isArray(domains) ? domains : [];

  const rows = list.slice(0, 10).map((d) => {
    const name = d?.domain || d?.name || 'Unnamed domain';
    const items = competitor?.items?.filter((i) => String(i?.source || '').toLowerCase().includes(String(name).toLowerCase().split('.')[0])) || [];
    return {
      title: name,
      status: items.length ? `${items.length} tracked item(s)` : 'watched, nothing captured yet',
      value: items.length ? String(items.length) : '—',
      tracked: true,
    };
  });

  return {
    available: rows.length > 0,
    rows,
    competitorItems: competitor?.total ?? 0,
    rankAvailable: false,
    // SHORT, operator-facing line. This is what the Automation panel shows.
    //
    // WHY TWO STRINGS: the long `rankReason` below is a justification written for
    // a reviewer ("showing one would be inventing a number"). It is the right
    // sentence in the right place - a tooltip or an API consumer that needs the
    // reasoning. It is the WRONG sentence to print four times across one panel,
    // which is what it used to do: the stat-tile note, the Local SEO footnote and
    // the AI advisor all repeated it verbatim, and the "Financials not connected"
    // advisor note then mentioned local rank a fourth time.
    //
    // The stance does not change: there is no GBP connection and no rank tracker,
    // so NO local position is shown. Fail closed - an absent metric is reported as
    // absent, never as zero and never as a guess.
    rankSummary: 'Not tracked — no Google Business Profile connection, so no local position is shown.',
    rankReason:
      'No Google Business Profile connection and no rank tracker exist in this app, so no local position is reported. Showing one would be inventing a number.',
    // Where these rows came from, so "watched" is not read as a live rank tracker.
    source: list.length && list[0]?.source === 'competitor-scout' ? 'competitor research records' : 'SEO domain watchlist',
    reason: rows.length
      ? null
      : 'No competitor domains found in either the SEO watchlist or the competitor scout store. Add domains in the SEO panel, or run a competitor scout.',
  };
}

/**
 * SUPPORT DESK.
 *
 * Also returned as a literal `[]` before. There is no support-ticket table in this
 * app, so inventing tickets would be fabrication. What IS real and actionable is the
 * outreach queue: items staged or approved and awaiting a reply, plus any that failed
 * to send. That is the Boss's actual outstanding correspondence, so it is what this
 * section now reports - labelled as correspondence, not as a ticketing system.
 */
export function buildSupportDesk() {
  let outreach = {};
  try { outreach = readOutreachState() || {}; } catch { outreach = {}; }
  const items = Array.isArray(outreach.items) ? outreach.items : [];

  const awaiting = items.filter((i) => ['ready', 'approved', 'staged'].includes(String(i?.status)));
  const failedSend = items.filter((i) => String(i?.status) === 'error');

  const rows = [
    {
      id: 'OUTREACH-AWAITING',
      customer: 'Outreach queue',
      issue: `${awaiting.length} message(s) written and awaiting the Boss's send`,
      summary: awaiting.length
        ? 'These are staged replies to buyer-intent posts. They are not sent until approved.'
        : 'Nothing is staged right now.',
      priority: awaiting.length > 20 ? 'High' : 'Low',
      draftReply: null,
    },
    {
      id: 'OUTREACH-FAILED',
      customer: 'Outreach sends',
      issue: `${failedSend.length} message(s) failed to send`,
      summary: failedSend.length
        ? failedSend.slice(0, 3).map((f) => String(f?.error || 'no recorded reason').slice(0, 120)).join(' | ')
        : 'No send failures recorded.',
      priority: failedSend.length ? 'High' : 'Low',
      draftReply: null,
    },
  ];

  return {
    available: items.length > 0,
    rows,
    isTicketingSystem: false,
    reason:
      'This app has no support-ticket table. This section reports the real outstanding correspondence (the outreach queue), not a ticketing system.',
  };
}
