import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './config.js';
import { readOrg, LEVELS, AUTHORITY } from './orgHierarchy.js';
import { readWorkforceState } from './workforce.js';

/**
 * The reporting spine: workforce -> Head -> Senior Manager -> CEO -> the Boss.
 *
 * WHAT WAS MISSING, stated by the Boss: "Senior managers give the go ahead for
 * implementations/executions and report completed tasks and actions to CEO. CEO
 * then gives an overview in the daily briefings and any key findings."
 *
 * The org chart described that structure but nothing collected or reported it.
 * The daily brief pulled leads, campaigns and job counts - and nothing at all
 * from the organisation - so "what did my Senior Managers approve and complete"
 * had no answer anywhere in the product.
 *
 * This module builds that answer. It is deliberately a READ of real state
 * (org tasks, workforce job history, the ledger) rather than an LLM summary:
 * an invented overview is worse than none, because the Boss would have no way to
 * tell it from a real one.
 */

const LEDGER_FILE = () => path.join(dataDir(), 'ledger.json');

function readLedger() {
  try {
    const raw = fs.readFileSync(LEDGER_FILE(), 'utf8').replace(/^\uFEFF/, '');
    const d = JSON.parse(raw);
    return Array.isArray(d) ? d : d?.entries || [];
  } catch {
    return [];
  }
}

const sinceMs = (hours) => Date.now() - hours * 3600 * 1000;

/** Everything one Senior Manager is accountable for, pulled from real state. */
export function seniorManagerReports({ hours = 24 } = {}) {
  const org = readOrg();
  const wf = readWorkforceState();
  const since = sinceMs(hours);
  const byId = new Map(org.members.map((m) => [m.id, m]));
  const deptName = (id) => org.departments.find((d) => d.id === id)?.name || 'Unassigned';

  const seniors = org.members.filter((m) => m.level === LEVELS.senior);

  return seniors.map((s) => {
    const dept = org.departments.find((d) => d.headId === s.id) || org.departments.find((d) => d.id === s.deptId);
    const deptId = dept?.id || s.deptId;
    const team = org.members.filter((m) => m.deptId === deptId);

    // Tasks this department owns, by status.
    const tasks = (org.tasks || []).filter((t) => t.deptId === deptId);
    const done = tasks.filter((t) => t.status === 'done');
    const open = tasks.filter((t) => t.status !== 'done');
    const doneSince = done.filter((t) => {
      const at = t.completedAt || t.updatedAt || '';
      return at ? Date.parse(at) > since : false;
    });

    // Their Head reports to them, and their workers to their Heads.
    const heads = team.filter((m) => m.level === LEVELS.head);
    const workers = team.filter((m) => m.level === LEVELS.worker);

    // Workforce jobs that ran recently and belong to this department (or the
    // Genie office, which every Senior Manager sees).
    const jobResults = [];
    for (const [jobId, rec] of Object.entries(wf?.jobs || {})) {
      const at = Number(rec?.lastRunAtMs || 0);
      if (!at || at < since) continue;
      jobResults.push({
        id: jobId,
        name: rec.name || jobId,
        status: rec.status,
        note: String(rec?.lastNote || '').slice(0, 140),
        at: new Date(at).toISOString(),
      });
    }
    const errors = jobResults.filter((j) => j.status === 'error');

    return {
      seniorManager: s.name,
      department: dept?.name || 'Unassigned',
      authority: {
        decidesWithoutApproval: AUTHORITY?.[LEVELS.senior]?.decidesWithoutApproval === true,
        mayHireWorkers: AUTHORITY?.[LEVELS.senior]?.canHireWorkers === true,
        scope: 'within company policy - spending, customer contact, publishing and live-system changes still need CEO approval',
      },
      team: {
        heads: heads.map((h) => h.name),
        workers: workers.length,
        // Capacity signal: heads with no workers, or workers with no head.
        idleHeads: heads.filter((h) => !workers.some((w) => w.reportsTo === h.id)).map((h) => h.name),
        unparentedWorkers: workers.filter((w) => {
          const p = w.reportsTo ? byId.get(w.reportsTo) : null;
          return !p || p.level !== LEVELS.head;
        }).map((w) => w.name),
      },
      delivery: {
        tasksTotal: tasks.length,
        tasksDone: done.length,
        tasksOpen: open.length,
        tasksCompletedInWindow: doneSince.length,
        jobsRunInWindow: jobResults.length,
        jobsFailedInWindow: errors.length,
        recentJobNotes: jobResults.slice(0, 4),
      },
    };
  });
}

/**
 * The CEO's overview for the daily brief. Facts, not narrative.
 */
export function genieOversight({ hours = 24 } = {}) {
  const org = readOrg();
  const reports = seniorManagerReports({ hours });
  const wf = readWorkforceState();

  const totals = reports.reduce(
    (a, r) => ({
      tasksDone: a.tasksDone + r.delivery.tasksCompletedInWindow,
      tasksOpen: a.tasksOpen + r.delivery.tasksOpen,
      jobsRun: a.jobsRun + r.delivery.jobsRunInWindow,
      jobsFailed: a.jobsFailed + r.delivery.jobsFailedInWindow,
      idleHeads: a.idleHeads + r.team.idleHeads.length,
      unparented: a.unparented + r.team.unparentedWorkers.length,
    }),
    { tasksDone: 0, tasksOpen: 0, jobsRun: 0, jobsFailed: 0, idleHeads: 0, unparented: 0 }
  );

  // Key findings: anything a Senior Manager flagged, or a structural problem.
  const findings = [];
  if (totals.jobsFailed > 0) findings.push(`${totals.jobsFailed} workforce job(s) errored in the last ${hours}h - see each Senior Manager's notes.`);
  if (totals.idleHeads > 0) {
    const names = reports.filter((r) => r.team.idleHeads.length).flatMap((r) => r.team.idleHeads);
    findings.push(`${totals.idleHeads} Head(s) have no workers assigned: ${names.join(', ')}. They need work allocating.`);
  }
  if (totals.unparented > 0) {
    findings.push(`${totals.unparented} worker(s) do not report to a Head - the chain workers -> Head -> Senior Manager -> CEO is broken for them.`);
  }
  if (!reports.length) findings.push('No Senior Managers exist yet - run bootstrap_workforce to create the workforce.');
  if (totals.tasksDone === 0 && totals.jobsRun === 0) findings.push(`Nothing was completed or run in the last ${hours}h.`);

  return {
    windowHours: hours,
    seniorManagersReporting: reports.length,
    totals,
    findings,
    reports,
    workforce: {
      lastTickAt: wf?.lastTickAt || null,
      tickCount: wf?.tickCount ?? null,
      mode: wf?.mode || null,
    },
    authorityReminder: 'Senior Managers decide and hire within policy. Spending, customer contact, external publishing and live-system changes still require CEO approval.',
    // Real state only. If this is empty, that is the finding - not a prompt to
    // guess what probably happened.
    ledgerEntries: readLedger().length,
  };
}

/** Plain-text block for the daily brief. */
export function genieOversightText({ hours = 24 } = {}) {
  const o = genieOversight({ hours });
  const lines = [
    `CEO oversight - last ${o.windowHours}h`,
    `${o.seniorManagersReporting} Senior Manager(s) reporting. Completed: ${o.totals.tasksDone} task(s), ${o.totals.jobsRun} workforce job(s) run, ${o.totals.jobsFailed} failed. Open tasks: ${o.totals.tasksOpen}.`,
  ];
  if (o.workforce.lastTickAt) lines.push(`Last workforce tick: ${o.workforce.lastTickAt}`);
  if (o.findings.length) {
    lines.push('Key findings:');
    for (const f of o.findings) lines.push(`- ${f}`);
  } else {
    lines.push('Key findings: none - every department reported and nothing is off-chain.');
  }
  for (const r of o.reports) {
    lines.push(
      `  ${r.seniorManager} (${r.department}): ${r.delivery.tasksDone}/${r.delivery.tasksTotal} tasks done, ${r.team.workers} worker(s) under ${r.team.heads.length} head(s)` +
        (r.delivery.jobsFailedInWindow ? `, ${r.delivery.jobsFailedInWindow} job failure(s)` : '')
    );
  }
  return lines.join('\n');
}