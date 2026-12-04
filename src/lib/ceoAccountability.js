import { createHash } from 'node:crypto';
import { deliveryOutcome } from './workforceDelivery.js';
import { flushOrg, LEVELS, primeOrg, readOrg, writeOrg } from './orgHierarchy.js';
import { createGoal, readGoals, updateGoal } from './workers.js';

const CEO_ID = 'mem-genie-executive';
const DAY = 86400000;
const CLOSED = new Set(['done', 'completed', 'cancelled', 'canceled', 'rejected', 'superseded', 'dropped']);
const FAILURE = new Set(['blocked', 'failed', 'partial', 'not-run']);
const DEPARTMENT_ALIASES = { Engineering: 'Development & Products', 'Owner Portal': 'Support & Social Operations (SSO)' };
const active = (member) => !!member && (!member.status || member.status === 'active');
const open = (task) => !CLOSED.has(String(task.status || '').toLowerCase());
const tally = (items, key) => items.reduce((counts, item) => {
  const value = key(item);
  counts[value] = (counts[value] || 0) + 1;
  return counts;
}, {});

function stableId(key) {
  return 'task-ceo-' + createHash('sha256').update(key).digest('hex').slice(0, 20);
}

function resolutionFor(job, result, requireApproval) {
  const reason = result.summary || 'No workflow receipt was recorded.';
  const evidence = 'Record the next run’s outcome and confirm that it satisfies the workflow’s acceptance criteria.';
  if (requireApproval) return {
    gate: 'owner approval', reason,
    action: 'Review the scope and latest evidence. Prepare the smallest safe change or draft and ask the owner to approve or decline that exact proposal.',
    verify: 'Record the owner’s decision. Run the approved scope through its normal entry point and record the result.',
  };
  if (job.id === 'app-engineer') return {
    gate: 'engineering verification', reason,
    action: 'Open the assigned finding and reproduce the recorded refusal in an isolated checkout. Correct the failing validation or build step before offering a retry.',
    verify: 'Run the focused acceptance checks and build, retain the receipt, and verify the deployed release before claiming delivery.',
  };
  if (job.id === 'price-feed-import' || job.id === 'retailer-price-refresh') return {
    gate: 'supplier data', reason,
    action: 'Identify the missing or stale source in the latest feed receipt. Refresh that source independently and check its date, provenance and exact product matches before importing.',
    verify: 'Read back the imported Builder data and catalogue result. Keep unverifiable offers held.',
  };
  if (['outreach-send', 'leads-sweep', 'auto-campaign'].includes(job.id)) return {
    gate: 'channel or delivery dependency', reason,
    action: 'Check the current source or channel status and identify which already-authorised route can proceed. Prepare drafts or keep the affected items blocked while access, consent or approval is resolved.',
    verify: 'Confirm the delivery or source result from the provider and link the receipt to the affected work.',
  };
  return {
    gate: job.overdue ? 'missing scheduled receipt' : 'workflow dependency', reason,
    action: job.overdue ? 'Check the schedule, host heartbeat and most recent exit. Repair the failed prerequisite and confirm the next due run starts.'
      : 'Isolate the first failure in the latest receipt and identify its owner. Correct the prerequisite or document an alternative that fits the same acceptance criteria.',
    verify: evidence,
  };
}

export function buildCeoAccountability(org, { jobs, savedWork, goals, rdWorkforce, salesTargets, now = Date.now() }) {
  const stamp = new Date(now).toISOString();
  const followUpAt = new Date(now + DAY).toISOString();
  const existingCeo = org.members.find(member => member.level === LEVELS.genie && active(member));
  const ceo = existingCeo || {
    id: CEO_ID, name: org.chain?.genie?.name || 'The Genie', level: LEVELS.genie, deptId: null,
    role: 'CEO / COO', focus: 'Executive decisions, work ownership, goal review and delivery oversight', status: 'active',
    createdAt: stamp, updatedAt: stamp, reportsTo: null, stats: {},
  };
  const members = existingCeo ? org.members : [...org.members.filter(member => member.id !== CEO_ID), ceo];
  const byId = new Map(members.map(member => [member.id, member]));
  const departments = new Map(org.departments.map(department => [department.id, department]));
  const tasks = new Map(org.tasks.map(task => [task.id, { ...task }]));
  const controls = new Map(org.tasks.filter(task => task.accountability?.key).map(task => [task.accountability.key, task]));
  const roster = org.departments.map(department => ({
    department,
    owner: active(byId.get(department.headId)) ? byId.get(department.headId) : ceo,
  }));
  const byName = new Map(roster.map(entry => [entry.department.name, entry]));
  const ceoOwner = { owner: ceo, department: null };
  const review = (task, fields = {}) => {
    const nextReview = Date.parse(task.accountability?.nextReviewAt || '');
    const reviewDue = !Number.isFinite(nextReview) || nextReview <= now;
    task.accountability = {
      ...task.accountability,
      ...(reviewDue ? { reviewedAt: stamp, nextReviewAt: followUpAt } : {}),
      ...fields,
    };
  };
  const put = (kind, suffix, title, entry, status, nextAction, evidence = null) => {
    const key = `${kind}:${suffix}`;
    const before = controls.get(key);
    if (before && ['checkpoint', 'staffing-decision'].includes(kind) && !open(before)) return before.id;
    const id = before?.id || stableId(key);
    const task = {
      ...before, id, title, deptId: entry.department?.id || null, assigneeId: entry.owner.id,
      assigneeName: entry.owner.name, assignedBy: ceo.id, assignedAt: before?.assignedAt || stamp,
      priority: status === 'blocked' ? 'high' : 'medium',
      status: kind === 'staffing-decision' && before ? before.status : status,
      notes: nextAction, result: evidence?.summary || '', completedAt: null,
    };
    review(task, { kind, key, nextAction, evidence });
    tasks.set(id, task);
    return id;
  };
  let repairedOwners = 0;
  for (const task of tasks.values()) {
    if (!open(task) || active(byId.get(task.assigneeId))) continue;
    const department = departments.get(task.deptId);
    const owner = byName.get(department?.name)?.owner || ceo;
    task.assigneeId = owner.id;
    task.assigneeName = owner.name;
    review(task, { nextAction: 'Confirm scope and accept or delegate this assignment. The previous owner was missing or inactive.' });
    repairedOwners++;
  }
  const staffingTasks = [...tasks.values()].filter(task => open(task) && task.title.startsWith('[CEO staffing request]'));
  const staffingKeys = new Set();
  for (const request of staffingTasks) {
    staffingKeys.add(`staffing-decision:${request.id}`);
    put('staffing-decision', request.id, `[CEO decision] ${request.title.slice('[CEO staffing request] '.length)}`,
      ceoOwner, 'assigned', 'Decide whether to reassign work, enable a suitable runner, or create a specialist. Record the decision against the source request.',
      { sourceTaskId: request.id, summary: request.notes || 'Staffing review requested.' });
  }
  for (const [key, prior] of controls) {
    if (!key.startsWith('staffing-decision:') || staffingKeys.has(key) || !open(prior)) continue;
    const task = tasks.get(prior.id);
    task.status = 'done';
    task.completedAt = stamp;
    task.result = 'The linked department staffing request was closed.';
    review(task, { nextAction: 'Review again if the department reopens its request.' });
  }
  let checkpoints = 0;
  for (const item of [...(savedWork.activeTasks || []), ...(savedWork.queuedTasks || [])]) {
    if (!open(item) || !item.title || item.title === '(untitled task)') continue;
    const key = item.id || item.title;
    const match = [...tasks.values()].some(task => !task.accountability?.key && task.title.trim().toLowerCase() === item.title.trim().toLowerCase());
    if (match) continue;
    put('checkpoint', key, `[CEO checkpoint] ${item.title.slice(0, 155)}`, ceoOwner, item.status === 'blocked' ? 'blocked' : 'assigned',
      'Revalidate this saved checkpoint against current live work. Link it to the existing task, delegate it, or keep any owner decision visible.',
      { source: 'GenieState', savedStatus: item.status || 'unverified' });
    checkpoints++;
  }
  const functions = jobs.map(job => {
    const entry = byName.get(DEPARTMENT_ALIASES[job.dept] || job.dept) || ceoOwner;
    const result = job.delivery || deliveryOutcome(job.id, job.lastResult);
    const manual = job.requiresManualStart === true;
    const gated = manual || (job.needsBoss && FAILURE.has(result.state));
    const needsFollowUp = job.id !== 'self-plan' && (gated || FAILURE.has(result.state) || job.overdue);
    const state = job.id === 'self-plan' ? 'reviewed' : result.state;
    const evidence = { jobId: job.id, state, lastRunAt: job.id === 'self-plan' ? stamp : job.lastRunAt || null,
      summary: job.id === 'self-plan' ? 'Scheduled CEO accountability review persisted.'
        : job.overdue ? 'The workflow is outside its expected receipt interval. ' + (result.summary || '') : result.summary };
    const resolution = needsFollowUp ? resolutionFor(job, result, gated) : null;
    const nextAction = resolution ? `${resolution.action} ${resolution.verify}`
      : 'Monitor the existing runner and verify its result against the expected outcome.';
    const taskId = put('function', job.id, `[Function] ${job.name}`, entry, needsFollowUp ? 'blocked' : 'in_progress', nextAction, evidence);
    if (resolution) tasks.get(taskId).accountability.resolution = resolution;
    return { taskId, jobId: job.id, owner: entry.owner.name, department: entry.department?.name || 'CEO office', state, needsFollowUp, lastRunAt: evidence.lastRunAt, resolution };
  });
  const operationalWork = [...tasks.values()].filter(task => open(task) && !['function', 'department-review'].includes(task.accountability?.kind));
  for (const task of operationalWork) {
    const owner = byId.get(task.assigneeId);
    const ageStart = Date.parse(task.updatedAt || task.assignedAt || '');
    const overdue = Number.isFinite(ageStart) && ageStart + DAY < now;
    const nextAction = task.accountability?.nextAction ||
      (task.status === 'blocked' ? 'Owner to resolve or escalate the recorded blocker.' :
        task.title.startsWith('[R&D ') ? 'Follow the linked finding and confirm patch and release evidence separately.' :
          'Owner to report progress, link a runnable workflow, or state the blocker.');
    review(task, { owner: owner?.name || null, overdue, nextAction });
  }
  const departmentReviews = roster.map(entry => {
    const { department } = entry;
    const work = operationalWork.filter(task => task.deptId === department.id);
    const ownedFunctions = functions.filter(item => item.department === department.name);
    const ownedGoals = goals.filter(goal => goal.dept === department.id || goal.dept === department.name);
    const late = work.filter(task => task.accountability.overdue).length;
    const blockers = work.filter(task => task.status === 'blocked').length + ownedFunctions.filter(item => item.needsFollowUp).length;
    const nextAction = blockers || late ? 'Follow up overdue work and failed or blocked functions. Escalate unresolved dependencies to the CEO.'
      : 'Review current progress, upcoming work and the evidence behind the department’s targets.';
    const taskId = put('department-review', department.id, `[Department review] ${department.name}`, entry, 'in_progress', nextAction, {
      summary: `${work.length} open work item(s), ${late} overdue for follow-up, ${blockers} blocker(s), ${ownedGoals.length} recorded goal(s).`,
    });
    return { taskId, department: department.name, owner: entry.owner.name, open: work.length, overdue: late, blockers, goals: ownedGoals.length };
  });
  const goalReviews = goals.filter(goal => goal.status !== 'dropped').map(goal => ({
    id: goal.id, owner: goal.owner || ceo.name, department: goal.dept || null,
    status: goal.status === 'active' && Date.parse(goal.deadline || '') < now ? 'behind' : goal.status,
  }));
  const goalIssues = new Set();
  for (const review of goalReviews) {
    if (review.status === 'met' || (review.department && review.status !== 'behind')) continue;
    const goal = goals.find(candidate => candidate.id === review.id);
    const entry = byName.get(review.department) || roster.find(item => item.department.id === review.department) || ceoOwner;
    goalIssues.add(`goal-review:${goal.id}`);
    put('goal-review', goal.id, `[Goal follow-up] ${goal.goal}`, entry, 'assigned',
      review.department ? 'Verify the current result and update this overdue goal from evidence.' :
        'Confirm whether this goal is still relevant and assign it to the appropriate department.',
      { goalId: goal.id, status: review.status, deadline: goal.deadline || null });
  }
  for (const [key, prior] of controls) {
    if (!key.startsWith('goal-review:') || goalIssues.has(key) || !open(prior)) continue;
    const task = tasks.get(prior.id);
    task.status = 'done';
    task.completedAt = stamp;
    task.result = 'The goal no longer requires this follow-up.';
  }
  const accountableWork = [...tasks.values()].filter(task => open(task) && !['function', 'department-review'].includes(task.accountability?.kind));
  for (const task of accountableWork) review(task, { owner: byId.get(task.assigneeId)?.name || null });
  const completedCounts = tally([...tasks.values()].filter(task => task.status === 'done'), task => task.assigneeId);
  const openCounts = tally([...tasks.values()].filter(open), task => task.assigneeId);
  const report = {
    reviewedAt: stamp, ceo: ceo.name, repairedOwners, checkpoints, staffingDecisions: staffingTasks.length,
    ownedWork: accountableWork.filter(task => active(byId.get(task.assigneeId))).length, openWork: accountableWork.length,
    overdue: accountableWork.filter(task => task.accountability.overdue).length,
    executiveOpen: accountableWork.filter(task => task.assigneeId === ceo.id).length,
    departmentReviews, functions, goalReviews,
    rd: { open: rdWorkforce.open, assigned: rdWorkforce.assigned, conflicts: rdWorkforce.conflicts.length, triage: rdWorkforce.triage || [] },
    businessTargets: salesTargets.map(({ label, target, cadence, current, reason }) => ({ label, target, cadence, current: current ?? null, reason })),
  };
  const next = {
    ...org, tasks: [...tasks.values()], accountability: report,
    members: members.map(member => ({ ...member, stats: { ...member.stats, tasksOpen: openCounts[member.id] || 0, tasksDone: completedCounts[member.id] || 0 } })),
  };
  return { next, report };
}

function reviewOperatingGoals(report) {
  const coverage = report.openWork ? Math.round(100 * report.ownedWork / report.openWork) : 100;
  const targets = [
    { goal: 'Assign an accountable owner to all open work', metric: 'ceo_owned_work_percent', target: 100, current: coverage },
    { goal: 'Review workload and follow-ups in every department', metric: 'ceo_departments_reviewed_percent', target: 100,
      current: report.departmentReviews.length ? 100 : 0 },
  ];
  const goals = readGoals();
  for (const target of targets) {
    const existing = goals.find(goal => goal.metric === target.metric && goal.status !== 'dropped');
    const goal = existing || createGoal({ ...target, owner: report.ceo, dept: 'CEO office', priority: 'high' });
    const status = target.current >= target.target ? 'met' : 'active';
    if (goal.current !== target.current || goal.status !== status) updateGoal(goal.id, { current: target.current, status });
  }
  for (const goal of report.goalReviews) {
    if (goal.status === 'behind' && goals.some(item => item.id === goal.id && item.status === 'active')) {
      updateGoal(goal.id, { status: 'behind' });
    }
  }
}

export async function runCeoAccountability(input) {
  await primeOrg();
  const { next, report } = buildCeoAccountability(readOrg(), { ...input, goals: readGoals() });
  writeOrg(next);
  const persisted = await flushOrg();
  if (!persisted.ok) throw new Error(persisted.error || 'CEO accountability could not be recorded.');
  reviewOperatingGoals(report);
  return report;
}
