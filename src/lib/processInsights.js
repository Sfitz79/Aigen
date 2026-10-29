/**
 * Process insights for the Owner Portal (R&D finding cc1ee00faf).
 *
 * "Intelligent Process Insights" - a lightweight analytics view computed from
 * records that already exist, with no ML and no new service:
 *   1. Leads captured per day (and by status) - from the leads CSV dates.
 *   2. Per-agent (workforce job) run counts: total / done / failed, last run,
 *      and the overall failure rate.
 *   3. Failed agent runs in the recent window.
 *
 * "Median time from sweep to qualified" is reported as null with a note: lead
 * records carry a capture date only - there is no qualified-at timestamp yet -
 * so the number cannot be computed honestly. Inventing it would breach the
 * "no invented numbers" rule. The note points at the one schema change that
 * would unlock it.
 *
 * Pure and side-effect free so it can be pinned by a test and reused by the
 * portal without touching storage.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function dayKey(d) {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function safeDate(v) {
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function computeProcessInsights({ leads = [], workforceJobs = [], now = new Date(), windowDays = 14 } = {}) {
  const nowDate = safeDate(now) || new Date();
  const windowStart = new Date(nowDate.getTime() - (windowDays - 1) * DAY_MS);
  const windowStartKey = dayKey(windowStart);

  // --- leads per day -------------------------------------------------------
  const parsedLeads = Array.isArray(leads) ? leads : [];
  const byDayMap = new Map();
  for (let i = windowDays - 1; i >= 0; i--) {
    const d = new Date(nowDate.getTime() - i * DAY_MS);
    byDayMap.set(dayKey(d), 0);
  }
  const byStatus = {};
  let leadsInWindow = 0;
  let totalLeads = 0;
  for (const l of parsedLeads) {
    totalLeads += 1;
    const status = String(l?.status || 'new').toLowerCase() || 'new';
    byStatus[status] = (byStatus[status] || 0) + 1;
    const dk = dayKey(l?.date || l?.capturedAt || l?.createdAt);
    if (dk && byDayMap.has(dk)) {
      byDayMap.set(dk, byDayMap.get(dk) + 1);
      leadsInWindow += 1;
    }
  }
  const leadsByDay = [...byDayMap.entries()].map(([date, count]) => ({ date, count }));

  // --- agent (workforce job) run counts -----------------------------------
  const jobs = Array.isArray(workforceJobs) ? workforceJobs : [];
  const recentCutoff = nowDate.getTime() - 30 * DAY_MS;
  let failedRuns30d = 0;
  let totalRuns30d = 0;
  const perJob = jobs.map((j) => {
    const history = Array.isArray(j?.history) ? j.history : [];
    let done = 0;
    let errors = 0;
    let lastRunAt = null;
    let lastStatus = j?.status || null;
    for (const h of history) {
      const at = safeDate(h?.at);
      if (at && (!lastRunAt || at > lastRunAt)) {
        lastRunAt = at;
        lastStatus = h?.status || lastStatus;
      }
      const st = String(h?.status || '').toLowerCase();
      if (st === 'done') done += 1;
      else if (st === 'error') {
        errors += 1;
        if (at && at.getTime() >= recentCutoff) failedRuns30d += 1;
      }
      if (at && at.getTime() >= recentCutoff) totalRuns30d += 1;
    }
    const runs = history.length;
    return {
      id: j?.id || null,
      name: j?.name || j?.id || 'Unnamed job',
      dept: j?.dept || null,
      status: j?.status || null,
      runs,
      done,
      errors,
      lastRunAt: lastRunAt ? lastRunAt.toISOString() : null,
      lastStatus,
      errorRate: runs > 0 ? Math.round((errors / runs) * 100) : 0,
    };
  });

  const totalRuns = perJob.reduce((a, j) => a + j.runs, 0);
  const totalErrors = perJob.reduce((a, j) => a + j.errors, 0);
  const failedJobs = perJob.filter((j) => j.errors > 0).length;
  const errorRate = totalRuns > 0 ? Math.round((totalErrors / totalRuns) * 100) : 0;

  return {
    generatedAt: nowDate.toISOString(),
    windowDays,
    leads: {
      total: totalLeads,
      inWindow: leadsInWindow,
      byStatus,
      byDay: leadsByDay,
      hotCount: (byStatus.new || 0) + (byStatus.contacted || 0) + (byStatus.follow_up || 0) + (byStatus.followup || 0),
    },
    agents: {
      totalJobs: jobs.length,
      totalRuns,
      totalErrors,
      failedJobs,
      failedRuns30d,
      totalRuns30d,
      errorRate,
      perJob,
    },
    // Honest gap: no qualified-at timestamp is stored on a lead, so a median
    // sweep->qualified cannot be computed without inventing a number.
    medianSweepToQualifiedDays: null,
    medianSweepToQualifiedNote:
      'Not computable yet: lead records carry a capture date only. To unlock this metric, store a qualified-at timestamp when a lead moves to quoted/won (see updateLead in src/lib/leads.js).',
  };
}
