/**
 * orgHierarchy.js — the PCTechGuy organisational model.
 *
 * Simon's directive (2026-09-14): the workflow structure is a proper company:
 *
 *   1. Owner (Simon)            — oversight, direction, feedback.
 *   2. The Genie (CEO)           — RUNS the business: makes decisions, sets
 *                                 targets, delivers results. Self-responsible,
 *                                 autonomous, execution-focused.
 *   3. Senior agents (dept heads) — lead a branch of the business (marketing,
 *                                 sales, finance, seo, sso, training, knowledge,
 *                                 development, research) and REPORT to the Genie.
 *   5. Manager agents             — lead a sub-department (e.g. inside marketing:
 *                                 Facebook posts; inside finance: capital
 *                                 generation). Report to their dept head.
 *   6. Workers                    — carry out the tasks their team lead assigns.
 *
 * The Genie designs the structure, creates/promotes agents, delegates work,
 * monitors output and reviews performance. This module is the authoritative
 * registry: departments, members, their reporting lines, tasks and reviews.
 *
 * State: .local/org.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './config.js';
import crypto from 'node:crypto';
import { workerSummary, goalSummary, logLedger } from './workers.js';
import { makeDurable } from './durable.js';
// The shipped org, used as a read-only seed. Bundled by the compiler, so it is
// present in the Vercel function where .local/org.json never is.
import orgSeed from './org-seed.json' with { type: 'json' };

const STATE_FILE = path.join(dataDir(), 'org.json');

export const LEVELS = {
  owner: 'owner',
  genie: 'genie', // CEO — the Genie. Everyone below reports here eventually.
  senior: 'senior', // SENIOR MANAGER — one per department. Reports to the Genie and decides within policy without asking.
  manager: 'manager', // retained for existing org rows; the workforce model uses senior/head/worker
  head: 'head', // HEAD — one per sub-department or function. Reports to the Senior Manager.
  worker: 'worker', // WORKER — reports to their Head.
};

export const LEVEL_LABEL = {
  [LEVELS.owner]: 'Owner',
  [LEVELS.genie]: 'CEO — The Genie',
  [LEVELS.senior]: 'Senior Manager — owns a department',
  [LEVELS.manager]: 'Manager (legacy level)',
  [LEVELS.head]: 'Head — owns a sub-department',
  [LEVELS.worker]: 'Worker — reports to a Head',
};

const RANK = {
  [LEVELS.owner]: 6,
  [LEVELS.genie]: 5,
  [LEVELS.senior]: 4,
  [LEVELS.manager]: 3,
  [LEVELS.head]: 2,
  [LEVELS.worker]: 1,
};

/**
 * Delegated authority, per level.
 *
 * Specified by the Boss:
 *   - A Senior Manager "can make decisions without approval from [the Genie] in
 *     line with company policy/rules"
 *   - ...is "responsible for setting and distributing targets and goals to the
 *     heads"
 *   - ...has "authority for creating more workers if head needs more"
 *   - A Head "formalizes plan to achieve goals", assigns workers, and asks for
 *     more workers if the workload demands it
 *   - Heads report results to the Senior Manager; the Senior Manager reports
 *     results to the Genie
 *
 * This is DATA, not a comment, so a decision-making tool can read it instead of
 * re-deriving the policy from prose. `decidesWithoutApproval` is deliberately
 * scoped: it is authority WITHIN a department's remit and inside company policy,
 * NOT blanket authority. Anything that spends money, contacts a customer,
 * publishes externally, or changes a live system still routes to the Genie -
 * see EXTERNAL_ACTIONS_REQUIRING_APPROVAL.
 */
export const AUTHORITY = {
  [LEVELS.senior]: {
    scope: 'department',
    decidesWithoutApproval: true,
    setsGoalsFor: [LEVELS.head],
    canHireWorkers: true,
    reportsResultsTo: LEVELS.genie,
  },
  [LEVELS.head]: {
    scope: 'sub-department',
    decidesWithoutApproval: false,
    setsGoalsFor: [LEVELS.worker],
    // A Head REQUESTS more workers; the Senior Manager decides. This is a real
    // distinction, not cosmetic - it is why canHireWorkers is false here.
    canHireWorkers: false,
    requestsWorkersFrom: LEVELS.senior,
    reportsResultsTo: LEVELS.senior,
  },
  [LEVELS.worker]: {
    scope: 'task',
    decidesWithoutApproval: false,
    canHireWorkers: false,
    reportsResultsTo: LEVELS.head,
  },
};

/**
 * Actions that NO ONE below the Genie may take unilaterally, regardless of
 * decidesWithoutApproval. Enforced by the tools that perform them, not by this
 * file alone.
 */
export const EXTERNAL_ACTIONS_REQUIRING_APPROVAL = [
  'spend_money',
  'contact_customer',
  'publish_external',
  'change_live_system',
  'delete_data',
  'commit_code',
];

function defaultOrg() {
  return {
    chain: {
      owner: { name: 'Simon', level: LEVELS.owner, note: 'Owner — oversight, direction, feedback.' },
      genie: { name: 'The Genie', level: LEVELS.genie, note: 'CEO/COO/Operations Manager — runs the business, sets targets, delivers results, holds the whole team accountable.' },
    },
    departments: [],
    members: [],
    tasks: [],
    reviews: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * The shipped org, bundled read-only as a SEED.
 *
 * Why this exists, measured 2026-10-01: https://aigen.pctechguy.app/development
 * rendered 0 departments, 0 members and 0 tasks while the standup on the same
 * page showed the workforce jobs running. STATE_FILE is dataDir(), which is
 * /tmp/aigen-local on Vercel - and /tmp is per-instance and wiped on a cold
 * start. So a cold instance called readOrg(), found nothing, fell back to
 * defaultOrg() (which is EMPTY by design) and wrote that empty org back. The
 * Development page could therefore never show the team, and pressing "Seed
 * default" appeared to work until the next cold start erased it again.
 *
 * The real org (16 members, 10 departments) lived only in the local
 * .local/org.json, which .vercelignore excludes from the deployment entirely.
 *
 * Reading the bundled seed first means a cold instance always starts from the
 * real org. Runtime writes still go to dataDir() and are still ephemeral - that
 * is a separate, still-open problem needing durable storage - but the org is no
 * longer silently empty, and this is the difference between "the workforce tab
 * is broken" and "the workforce tab shows the team".
 */
function seededOrg() {
  try {
    const seed = orgSeed;
    if (seed && Array.isArray(seed.members) && seed.members.length) {
      return JSON.parse(JSON.stringify(seed));
    }
  } catch {
    /* fall through to the empty default */
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Durable org state.                                                    */
/*                                                                        */
/* readOrg()/writeOrg() keep their SYNCHRONOUS signatures because there   */
/* are 34 readOrg call sites across the app and converting them all to   */
/* async would be the highest-risk change available in a working          */
/* production system. Instead the synchronous pair is now backed by       */
/* makeDurable: the same values, the same file, plus Neon underneath.     */
/*                                                                        */
/* primeOrg() must be awaited once at the top of a route handler and       */
/* flushOrg() after a mutation. Both are safe no-ops when no DATABASE_URL  */
/* is configured, so local dev and self-hosted need no database.          */
/* ------------------------------------------------------------------ */

function readOrgFile() {
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8').replace(/^\uFEFF/, ''));
    // A present-but-empty runtime file must not mask the seed, otherwise the one
    // bad cold start writes an empty org and every later read trusts it.
    if (data && data.chain && (data.members?.length || data.departments?.length)) {
      return data;
    }
  } catch {
    /* no runtime state yet - expected on a cold instance */
  }
  return seededOrg() || defaultOrg();
}

function writeOrgFile(org) {
  org.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(org, null, 2), 'utf8');
}

const durableOrg = makeDurable({
  key: 'org',
  readLocal: readOrgFile,
  writeLocal: (org) => {
    writeOrgFile(org);
    try { logLedger({ kind: 'org', action: 'persist', memberCount: org.members.length, deptCount: org.departments.length }); } catch { /* ledger is best-effort */ }
  },
});

/** Load the durable org into memory. Await at the top of a route handler. */
export const primeOrg = () => durableOrg.prime();
/** Await queued durable writes. Await after a mutation. */
export const flushOrg = () => durableOrg.flush();

export function readOrg() {
  return durableOrg.read();
}

export function writeOrg(org) {
  return durableOrg.write(org);
}

export function resetOrg() {
  const fresh = defaultOrg();
  writeOrg(fresh);
  return fresh;
}

export function newId(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

/* ------------------------------------------------------------------ */
/* Departments                                                         */
/* ------------------------------------------------------------------ */

export function addDepartment({ name, mandate = '', headName = null, note = '' } = {}) {
  if (!name) throw new Error('A department name is required.');
  const org = readOrg();
  const dup = org.departments.some((d) => d.name.toLowerCase() === String(name).toLowerCase());
  if (dup) throw new Error(`Department "${name}" already exists.`);

  const dept = {
    id: newId('dept'),
    name: String(name).trim(),
    mandate: String(mandate || '').trim(),
    note: String(note || '').trim(),
    headId: null,
    goals: [],
    createdAt: new Date().toISOString(),
    active: true,
  };
  org.departments.push(dept);
  writeOrg(org);
  logLedger({ kind: 'org', action: 'add_department', name: dept.name });

  // Optionally create/assign the department head in the same call.
  if (headName) {
    const head = addMember({ name: headName, level: LEVELS.senior, deptId: dept.id, role: `${dept.name} department head` });
    return { department: dept, head };
  }
  return { department: dept };
}

export function updateDepartment(id, patch = {}) {
  const org = readOrg();
  const idx = org.departments.findIndex((d) => d.id === id);
  if (idx === -1) throw new Error('Department not found.');
  const before = org.departments[idx];
  org.departments[idx] = { ...before, ...patch, updatedAt: new Date().toISOString() };
  writeOrg(org);
  logLedger({ kind: 'org', action: 'update_department', name: org.departments[idx].name });
  return { before, after: org.departments[idx] };
}

export function removeDepartment(id) {
  const org = readOrg();
  const idx = org.departments.findIndex((d) => d.id === id);
  if (idx === -1) return false;
  const [removed] = org.departments.splice(idx, 1);
  // Reassign members of the removed dept as unassigned rather than deleting them.
  org.members = org.members.map((m) => (m.deptId === id ? { ...m, deptId: null } : m));
  writeOrg(org);
  logLedger({ kind: 'org', action: 'remove_department', name: removed.name });
  return true;
}

/* ------------------------------------------------------------------ */
/* Members (people / agent roles)                                      */
/* ------------------------------------------------------------------ */

export function addMember({ name, level = LEVELS.worker, deptId = null, role = '', focus = '', reportsTo = null, agentFile = '', tools = [] } = {}) {
  if (!name) throw new Error('A member name is required.');
  const org = readOrg();
  const dup = org.members.some((m) => m.name.toLowerCase() === String(name).toLowerCase());
  if (dup) throw new Error(`Member "${name}" already exists in the org.`);

  // Validate level + parent.
  const lvl = LEVELS[level] || LEVELS.worker;
  if (deptId && !org.departments.some((d) => d.id === deptId)) throw new Error('Department not found.');
  if (reportsTo && !org.members.some((m) => m.id === reportsTo)) throw new Error(`Reports-to member ${reportsTo} not found.`);

  const member = {
    id: newId('mem'),
    name: String(name).trim(),
    level: lvl,
    deptId: deptId || null,
    role: String(role || '').trim(),
    focus: String(focus || '').trim(),
    reportsTo: reportsTo || null,
    agentFile: String(agentFile || '').trim(),
    tools: Array.isArray(tools) ? tools : [],
    status: 'active', // active | idle | on_leave | dismissed
    stats: { tasksDone: 0, tasksOpen: 0, rating: null, lastReview: null },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  org.members.push(member);
  // If this is a senior, optionally tag it as the department head.
  if (lvl === LEVELS.senior && member.deptId && !org.departments.find((d) => d.id === member.deptId)?.headId) {
    const d = org.departments.find((d) => d.id === member.deptId);
    d.headId = member.id;
  }
  writeOrg(org);
  logLedger({ kind: 'org', action: 'hire', name: member.name, level: lvl });
  return member;
}

export function updateMember(id, patch = {}) {
  const org = readOrg();
  const idx = org.members.findIndex((m) => m.id === id);
  if (idx === -1) throw new Error('Member not found.');
  const before = org.members[idx];
  const next = { ...before, ...patch, updatedAt: new Date().toISOString() };
  if (patch.level && patch.level !== before.level) {
    next.stats = next.stats || before.stats || {};
    logLedger({ kind: 'org', action: 'promote', name: before.name, level: patch.level });
    // If promoted to senior and they have a dept without a head, make them the head.
    if (patch.level === LEVELS.senior && next.deptId) {
      const d = org.departments.find((d) => d.id === next.deptId);
      if (d && !d.headId) d.headId = id;
    }
  }
  org.members[idx] = next;
  org.departments = org.departments.map((d) => {
    if (d.headId === id && next.level !== LEVELS.senior) return { ...d, headId: null };
    return d;
  });
  writeOrg(org);
  return { before, after: org.members[idx] };
}

export function removeMember(id) {
  const org = readOrg();
  const idx = org.members.findIndex((m) => m.id === id);
  if (idx === -1) return false;
  const [removed] = org.members.splice(idx, 1);
  // Re-point subordinates up a level to the removed member's own manager (or null).
  const newReportsTo = removed.reportsTo;
  org.members = org.members.map((m) => (m.reportsTo === id ? { ...m, reportsTo: newReportsTo } : m));
  org.departments = org.departments.map((d) => (d.headId === id ? { ...d, headId: null } : d));
  writeOrg(org);
  logLedger({ kind: 'org', action: 'dismiss', name: removed.name });
  return true;
}

export function promoteMember(id, level) {
  const org = readOrg();
  const member = org.members.find((m) => m.id === id);
  if (!member) throw new Error('Member not found.');
  if (!LEVELS[level]) throw new Error(`Unknown level "${level}". Valid: senior | manager | worker.`);
  const result = updateMember(id, { level: LEVELS[level] });
  return {
    text: `${result.after.name} is now ${LEVEL_LABEL[LEVELS[level]]}.`,
    member: result.after,
  };
}

export function setDepartmentHead(deptId, memberId) {
  const org = readOrg();
  const d = org.departments.find((x) => x.id === deptId);
  const m = org.members.find((x) => x.id === memberId);
  if (!d) throw new Error('Department not found.');
  if (!m) throw new Error('Member not found.');
  // A department is headed by a `head`, and may also be headed by its `senior`
  // (director). Accepting both keeps this working across the level change: the
  // Boss's chain is Genie -> director (senior) -> function manager -> department
  // head -> worker, so a director can legitimately be recorded as the head of
  // their own department while the day-to-day `head` slot is also filled.
  if (m.level !== LEVELS.head && m.level !== LEVELS.senior) {
    throw new Error(`Member "${m.name}" must be a department head (or a director) to head "${d.name}". Promote them first.`);
  }
  d.headId = memberId;
  // Move the head's deptId to this department.
  org.members = org.members.map((x) => (x.id === memberId ? { ...x, deptId } : x));
  writeOrg(org);
  logLedger({ kind: 'org', action: 'set_head', dept: d.name, name: m.name });
  return { ok: true, department: d, head: org.members.find((x) => x.id === memberId) };
}

/* ------------------------------------------------------------------ */
/* Tasks (delegation down the chain)                                   */
/* ------------------------------------------------------------------ */

export function assignTask({ title, deptId = null, assigneeId, assignedBy = 'genie', priority = 'medium', goalId = '', notes = '', taskType = '' } = {}) {
  if (!title) throw new Error('A task title is required.');
  if (!assigneeId) throw new Error('An assignee (member id) is required.');
  const org = readOrg();
  const assignee = org.members.find((m) => m.id === assigneeId);
  if (!assignee) throw new Error('Assignee member not found.');
  if (deptId && !org.departments.some((d) => d.id === deptId)) throw new Error('Department not found.');

  const task = {
    id: newId('task'),
    title: String(title).trim(),
    deptId: deptId || assignee.deptId || null,
    assigneeId,
    assigneeName: assignee.name,
    assignedBy: String(assignedBy || 'genie').trim(),
    assignedAt: new Date().toISOString(),
    priority: String(priority || 'medium'), // high | medium | low
    status: 'assigned', // assigned | in_progress | done | blocked
    goalId: String(goalId || ''),
    notes: String(notes || '').trim(),
    ...(taskType ? { taskType: String(taskType).trim() } : {}),
    result: '',
    completedAt: null,
  };
  org.tasks.unshift(task);
  assignee.stats = assignee.stats || { tasksDone: 0, tasksOpen: 0, rating: null, lastReview: null };
  assignee.stats.tasksOpen = (assignee.stats.tasksOpen || 0) + 1;
  writeOrg(org);
  logLedger({ kind: 'org', action: 'delegate', task: task.title, to: assignee.name, priority });
  return task;
}

export function setTaskStatus(taskId, status, { result = '', notes = '', evidence = null } = {}) {
  const org = readOrg();
  const idx = org.tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) throw new Error('Task not found.');
  const before = org.tasks[idx];
  const next = { ...before, status, notes: notes || before.notes, updatedAt: new Date().toISOString() };
  if (status === 'done') {
    const summary = String(result || '').trim();
    const kind = String(evidence?.kind || '').trim();
    const reference = String(evidence?.reference || '').trim();
    if (!summary || !kind || !reference) throw new Error('Closing a task requires a result and evidence with a kind and reference.');
    if (before.rdStage === 'release_pending' && kind !== 'release') throw new Error('Closing a release-pending task requires release evidence.');
    if (before.rdIntent === 'feasibility' && kind !== 'scope-decision') throw new Error('Closing a feasibility task requires a recorded scope decision.');
    if (before.taskType === 'social_draft' && kind !== 'draft') throw new Error('A social draft task requires draft evidence.');
    next.completedAt = new Date().toISOString();
    next.result = summary;
    next.completionEvidence = { kind, reference, recordedAt: next.completedAt };
  }
  org.tasks[idx] = next;

  // Update assignee stats.
  const assignee = org.members.find((m) => m.id === before.assigneeId);
  if (assignee) {
    assignee.stats = assignee.stats || { tasksDone: 0, tasksOpen: 0, rating: null, lastReview: null };
    if (before.status !== 'done' && status === 'done') {
      assignee.stats.tasksDone = (assignee.stats.tasksDone || 0) + 1;
      assignee.stats.tasksOpen = Math.max(0, (assignee.stats.tasksOpen || 0) - 1);
    }
    if (status !== 'done' && before.status === 'done') {
      assignee.stats.tasksOpen = (assignee.stats.tasksOpen || 0) + 1;
    }
  }
  writeOrg(org);
  logLedger({ kind: 'org', action: 'task_done', task: next.title, status });
  return next;
}

export function updateTask(id, patch = {}) {
  const org = readOrg();
  const idx = org.tasks.findIndex((t) => t.id === id);
  if (idx === -1) throw new Error('Task not found.');
  const before = org.tasks[idx];
  const next = { ...before, ...patch, updatedAt: new Date().toISOString() };
  org.tasks[idx] = next;
  writeOrg(org);
  return next;
}

/* ------------------------------------------------------------------ */
/* Reviews / performance                                               */
/* ------------------------------------------------------------------ */

export function reviewMember({ memberId, by = 'genie', rating = null, notes = '' } = {}) {
  if (!memberId) throw new Error('A member id is required.');
  const org = readOrg();
  const member = org.members.find((m) => m.id === memberId);
  if (!member) throw new Error('Member not found.');
  const r = Number(rating);
  if (rating != null && (Number.isNaN(r) || r < 0 || r > 5)) throw new Error('Rating must be 0-5.');

  const review = {
    id: newId('rev'),
    memberId,
    by: String(by || 'genie').trim(),
    rating: Number.isNaN(r) ? null : r,
    notes: String(notes || '').trim(),
    at: new Date().toISOString(),
  };
  org.reviews.unshift(review);

  member.stats = member.stats || { tasksDone: 0, tasksOpen: 0, rating: null, lastReview: null };
  if (!Number.isNaN(r)) {
    member.stats.rating = rating;
    member.stats.lastReview = review.at;
  }
  writeOrg(org);
  logLedger({ kind: 'org', action: 'review', name: member.name, rating, notes: notes.slice(0, 60) || '' });
  return review;
}

/* ------------------------------------------------------------------ */
/* Views / context                                                     */
/* ------------------------------------------------------------------ */

/** Build the full org tree: deps -> heads -> managers -> workers. */
export function orgChart() {
  const org = readOrg();
  const { owner, genie } = org.chain || {};
  const deps = org.departments || [];
  const members = org.members || [];

  const byDept = (id) =>
    members
      .filter((m) => m.deptId === id)
      .sort((a, b) => RANK[b.level] - RANK[a.level]);

  const departments = deps.map((d) => {
    const head = members.find((m) => m.id === d.headId);
    const team = byDept(d.id).filter((m) => m.id !== d.headId);
    return {
      id: d.id,
      name: d.name,
      mandate: d.mandate,
      note: d.note,
      head: head || null,
      headId: d.headId,
      team,
      goals: d.goals || [],
      openTasks: (org.tasks || []).filter((t) => t.deptId === d.id && t.status !== 'done').length,
      doneTasks: (org.tasks || []).filter((t) => t.deptId === d.id && t.status === 'done').length,
    };
  });

  // Members not yet in a department.
  const unassigned = members.filter((m) => !m.deptId);

  const tasks = (org.tasks || []).map((t) => {
    const dept = deps.find((d) => d.id === t.deptId);
    return { ...t, deptName: dept ? dept.name : 'unassigned' };
  });

  const goals = goalSummary();
  const workers = workerSummary();

  return {
    owner,
    genie,
    departments,
    unassigned,
    tasks,
    reviews: org.reviews || [],
    accountability: org.accountability || null,
    totals: {
      departments: deps.length,
      members: members.length,
      byLevel: {
        senior: members.filter((m) => m.level === LEVELS.senior).length,
        manager: members.filter((m) => m.level === LEVELS.manager).length,
        worker: members.filter((m) => m.level === LEVELS.worker).length,
      },
      tasksOpen: tasks.filter((t) => t.status !== 'done').length,
      tasksDone: tasks.filter((t) => t.status === 'done').length,
      goals: goals,
      workerRuns: workers,
    },
  };
}

/** Compact, prompt-friendly summary injected into Genie context. */
export function orgContext() {
  const chart = orgChart();
  const parts = [];

  const chains = [];
  for (const d of chart.departments) {
    if (d.head) chains.push(`${d.name} → head: ${d.head.name}${d.head.role ? ` (${d.head.role})` : ''}`);
  }

  parts.push(`ORGANISATION (${chart.totals.members} members, ${chart.totals.departments} depts)`);
  parts.push(`Owner: ${chart.owner?.name || 'Simon'} (oversight) → You (The Genie, CEO/COO) run the business, set targets, deliver results.`);
  if (chart.accountability) {
    const current = chart.accountability;
    parts.push(`Last CEO review ${current.reviewedAt}: you own ${current.executiveOpen} open item(s), including ${current.staffingDecisions} staffing decision(s). ${current.overdue} work item(s) are overdue for follow-up. Use org_status to inspect evidence and resolve your own decisions first.`);
  }
  if (chains.length) parts.push(`Department heads reporting to you:\n${chains.map((c) => `  ${c}`).join('\n')}`);

  for (const d of chart.departments) {
    const lines = [];
    if (d.head) {
      const headStats = d.head.stats || {};
      lines.push(`  Head: ${d.head.name} — ${d.head.focus || d.head.role || 'general'} (${headStats.tasksDone || 0} tasks done, ${headStats.tasksOpen || 0} open${headStats.rating != null ? `, last rating ${headStats.rating}/5` : ''})`);
    }
    const managers = d.team.filter((m) => m.level === LEVELS.manager);
    const workers = d.team.filter((m) => m.level !== LEVELS.manager);
    if (managers.length) lines.push(`  Managers: ${managers.map((m) => `${m.name} (${m.focus || 'leading a sub-team'})`).join('; ')}`);
    if (workers.length) lines.push(`  Workers: ${workers.map((m) => `${m.name} (${m.focus || 'executor'})`).join('; ')}`);
    if (d.openTasks) lines.push(`  Open tasks: ${d.openTasks}`);
    parts.push(`${d.name}:${d.mandate ? ` ${d.mandate}` : ''}\n${lines.join('\n') || '  (no members yet — build this team)'}`);
  }

  const goals = goalSummary();
  const deptGoals = goals.goals.filter((g) => g.status !== 'dropped' && g.dept);
  if (deptGoals.length) {
    parts.push(`GOALS BY DEPARTMENT:\n${deptGoals.map((g) => `  [${g.priority}] ${g.goal} → ${g.dept} (owner: ${g.owner}) — ${g.current}/${g.target ?? 'n/a'} ${g.metric} — ${g.status}`).join('\n')}`);
  } else if (goals.goals.length) {
    parts.push(`ACTIVE GOALS: ${goals.goals.filter((g) => g.status === 'active').map((g) => `"${g.goal}" (${g.dept || 'no department yet'} — owner ${g.owner})`).join('; ')}`);
  }

  const open = chart.tasks.filter((t) => t.status !== 'done').slice(0, 15);
  if (open.length) {
    parts.push(`DELEGATED TASKS IN FLIGHT:\n${open.map((t) => `  [${t.priority}] ${t.title} → ${t.assigneeName} (${t.deptName || 'unassigned'}) — ${t.status}`).join('\n')}`);
  }
  if (chart.unassigned.length) parts.push(`UNASSIGNED MEMBERS (place them in a department): ${chart.unassigned.map((m) => `${m.name} (${m.level})`).join(', ')}`);

  return `\n\n=== YOUR COMPANY ORGANISATION (you are the CEO/COO — build, manage and hold this team accountable) ===\n${parts.join('\n\n')}`;
}

/* ------------------------------------------------------------------ */
/* Seed the initial organisation                                       */
/* ------------------------------------------------------------------ */

/**
 * Seed the default company per Simon's mandate. The Genie is the architect and
 * can restructure at any time via create_department / hire / promote /
 * delegate / review_team. This is the starter chart so the engine has a real
 * hierarchy from day one.
 */
export function seedDefaultOrg() {
  const org = readOrg();
  // readOrg() now falls back to the bundled seed, so an org that merely LOOKS
  // populated may still be the seed with no runtime state behind it. Seeding on
  // top of the seed would duplicate every department and member, so test the
  // RUNTIME file specifically rather than the effective view.
  let hasRuntimeState = false;
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8').replace(/^\uFEFF/, ''));
    hasRuntimeState = !!(raw && raw.members?.length);
  } catch {
    hasRuntimeState = false;
  }
  if (hasRuntimeState) return { ok: false, note: 'Org already seeded.' };

  addDepartment({
    name: 'Marketing',
    mandate: 'Brand, campaigns, content, social media and adverts. Every piece on-brand, studio-grade, image/video-attached, CTA-forward.',
    headName: 'Brand & Campaigns Director',
    note: 'Existing agents: copywriter_social, persona_builder, platform_formatter, video_scriptwriter, pre_campaign_content_strategist, carousel_growth_engine.',
  });

  addDepartment({
    name: 'Sales',
    mandate: 'Leads, outreach, CRM, follow-ups, auto-send. Turn every buyer-intent lead into a pitched, priced, chased sale.',
    headName: 'Sales Director',
    note: 'Existing agents: facebook_group_lead_scout, reddit_community. Runs with leads-sweep, stage-leads, outreach-send, email-scan.',
  });

  addDepartment({
    name: 'Finance',
    mandate: 'Funding (grants / partners / investment for a sole trader), FREE client financing (PayPal Pay in 3, Klarna, Zettle), pricing & margins, costs.',
    headName: 'Finance Director',
    note: 'See docs/financing-plan.md. Free client financing is a priority.',
  });

  addDepartment({
    name: 'SEO / AEO',
    mandate: 'pctechguyonline visibility across search engines AND AI crawlers/citation engines (Google, Bing, ChatGPT, Claude, Gemini, Perplexity).',
    headName: 'SEO Director',
    note: 'Existing agents: seo_specialist, aeo_foundations_architect, ai_citation_strategist, agentic_search_optimizer.',
  });

  addDepartment({
    name: 'Research & Intelligence',
    mandate: 'Market intel, competitor probes, component pricing, OEM/brand programmes, new channels and tools. Keep the business current.',
    headName: 'Head of Research',
    note: 'Existing tools: market_research, probe_competitors, sales_channels, oem_programmes, model_knowledge.',
  });

  addDepartment({
    name: 'Development & Products',
    mandate: 'Engineering + product lead for ALL products: AI Builder (pctechguy.app), Crimson OS, PCTG System Optimizer, PCPitstop, and aigen itself.',
    headName: 'Head of Development',
    note: 'Existing agents: laravel_senior_developer. Design/function/production lead is the Genie.',
  });

  addDepartment({
    name: 'Training & Onboarding',
    mandate: 'Agent onboarding, training docs, playbooks, and capability improvement so every agent ships brand-grade work.',
    headName: 'Training Lead',
  });

  addDepartment({
    name: 'Knowledge & Brand Brain',
    mandate: 'Brand Brain, brand kit, web intelligence, past marketing, manual brain. Keep every generator trained on the real brand.',
    headName: 'Knowledge Lead',
  });

  addDepartment({
    name: 'Support & Social Operations (SSO)',
    mandate: 'Customer/support operations across social channels + sales support ops: replies, reviews, follow-ups, escalation, review capture (100% 5-star).',
    headName: 'Support Ops Lead',
    note: 'Protect the 100% 5-star reputation. Every customer/partner output goes through Brand Brain QC.',
  });

  // Add manager + worker layers under Marketing, Sales and Finance to
  // demonstrate the chain. Re-read after each write so ids stay in sync.
  const marketingHead = readOrg().members.find((m) => m.deptId === readOrg().departments.find((d) => d.name === 'Marketing')?.id);
  addMember({ name: 'Social Content Manager', level: LEVELS.manager, deptId: marketingHead.deptId, role: 'Manages social publishing across FB/IG/TikTok/X', focus: 'Facebook + Instagram posts', reportsTo: marketingHead.id, agentFile: 'copywriter_social' });
  addMember({ name: 'Advert Production Manager', level: LEVELS.manager, deptId: marketingHead.deptId, role: 'Runs the advert pipeline (script → video → voiceover → MP4)', focus: 'photo-real adverts', reportsTo: marketingHead.id, agentFile: 'video_scriptwriter' });

  const salesHead = readOrg().members.find((m) => m.deptId === readOrg().departments.find((d) => d.name === 'Sales')?.id);
  addMember({ name: 'Lead Scout', level: LEVELS.worker, deptId: salesHead.deptId, role: 'Sweeps forums/groups/RSS for UK buyer-intent leads', focus: 'lead discovery', reportsTo: salesHead.id, agentFile: 'facebook_group_lead_scout' });
  addMember({ name: 'Outreach Executor', level: LEVELS.worker, deptId: salesHead.deptId, role: 'Stages + sends tailored outreach pitches', focus: 'outreach & follow-ups', reportsTo: salesHead.id, agentFile: 'reddit_community' });

  const financeHead = readOrg().members.find((m) => m.deptId === readOrg().departments.find((d) => d.name === 'Finance')?.id);
  addMember({ name: 'Capital Sourcing Analyst', level: LEVELS.manager, deptId: financeHead.deptId, role: 'Researches grants/partners/investment for the sole trader', focus: 'capital generation', reportsTo: financeHead.id });
  addMember({ name: 'Client Finance Analyst', level: LEVELS.manager, deptId: financeHead.deptId, role: 'Free client financing options (PayPal Pay in 3, Klarna, Zettle)', focus: 'free client financing', reportsTo: financeHead.id });

  const seeded = readOrg();
  logLedger({ kind: 'org', action: 'seed', deptCount: seeded.departments.length, memberCount: seeded.members.length });
  return { ok: true, note: `Seeded ${seeded.departments.length} departments and ${seeded.members.length} members.` };
}

export default {
  LEVELS,
  LEVEL_LABEL,
  readOrg,
  writeOrg,
  resetOrg,
  addDepartment,
  updateDepartment,
  removeDepartment,
  addMember,
  updateMember,
  removeMember,
  promoteMember,
  setDepartmentHead,
  assignTask,
  setTaskStatus,
  updateTask,
  reviewMember,
  orgChart,
  orgContext,
  seedDefaultOrg,
};
