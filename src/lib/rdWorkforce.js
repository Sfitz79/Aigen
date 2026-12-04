import { assignTask, flushOrg, primeOrg, readOrg, updateTask } from './orgHierarchy.js';
import { primeScout, readRdScout } from './rdScout.js';
import { findingWorkflow } from './rdWorkflow.js';
import { runAppEngineer } from './productControl.js';
import { WORKER_QUEUE_REVIEW_LIMIT } from './departmentWorkforce.js';
import { rdAssignmentIntent, rdFindingId, rdPatchAssignmentBlock } from './rdAssignmentPolicy.js';

const ENGINEERS = {
  aigen: 'rd_engineer_aigen',
  builder: 'rd_engineer_pc_builder',
  optimizer: 'rd_engineer_optimizer_pro',
  pcpitstop: 'rd_engineer_pcpitstop',
  crimson: 'rd_engineer_crimson_os',
};
const PRIORITY = { critical: 0, high: 1, medium: 2, low: 3 };
const OPEN = new Set(['assigned', 'in_progress', 'blocked']);
const findingId = rdFindingId;
const priority = (finding) => PRIORITY[finding.priority] ?? PRIORITY.medium;

function desiredAgent(finding, workflow) {
  if (!workflow.readyToImplement || !Object.hasOwn(ENGINEERS, finding.product)) {
    return workflow.lane === 'engineering-blocked' && Object.hasOwn(ENGINEERS, finding.product)
      ? ENGINEERS[finding.product]
      : 'rd_triage_intake';
  }
  if (finding.routingNote?.route || (finding.product === 'pcpitstop' && /donat|pay.what.you|gofundme/i.test(finding.title || ''))) {
    return 'rd_triage_intake';
  }
  return ENGINEERS[finding.product];
}

export function planRdWorkforce(findings, org, now = Date.now()) {
  const members = new Map(org.members.map(member => [member.id, member]));
  const byRole = new Map(org.members.filter(member => member.agentFile && (!member.status || member.status === 'active'))
    .map(member => [member.agentFile, member]));
  const tasksByFinding = new Map();
  for (const task of org.tasks) {
    const id = findingId(task);
    if (!id || !OPEN.has(task.status)) continue;
    const tasks = tasksByFinding.get(id) || [];
    tasks.push(task);
    tasksByFinding.set(id, tasks);
  }
  const plan = { assignments: [], staffing: [], conflicts: [], engineering: [], scopeReviews: [], open: 0 };
  const loads = new Map();
  const lastAttempt = new Map();
  for (const task of org.tasks) {
    if (!findingId(task) || !task.rdAttemptAt) continue;
    lastAttempt.set(task.assigneeId, Math.max(lastAttempt.get(task.assigneeId) || 0, Date.parse(task.rdAttemptAt) || 0));
  }
  for (const finding of findings) {
    if (['implemented', 'rejected'].includes(finding.status)) continue;
    plan.open++;
    const workflow = findingWorkflow(finding, now);
    const tasks = tasksByFinding.get(finding.id) || [];
    if (tasks.length > 1) {
      plan.conflicts.push(finding.id);
      continue;
    }
    const [task] = tasks;
    if (task && rdAssignmentIntent(task) === 'feasibility') plan.scopeReviews.push({ task, finding });
    const role = desiredAgent(finding, workflow);
    const owner = task ? members.get(task.assigneeId) : byRole.get(role);
    if (!owner || !owner.agentFile || (owner.status && owner.status !== 'active')) {
      const key = owner?.agentFile || role;
      const gap = loads.get(key) || { role: key, member: null, demand: 0, unstaffed: 0 };
      gap.unstaffed++;
      loads.set(key, gap);
      continue;
    }
    const load = loads.get(owner.agentFile) || { role: owner.agentFile, member: owner, demand: 0, unstaffed: 0 };
    if (workflow.lane !== 'engineering-blocked' && task?.rdRouted !== true) load.demand++;
    loads.set(owner.agentFile, load);
    if (!task) plan.assignments.push({ finding, owner, workflow });
    if (task && owner.agentFile === ENGINEERS[finding.product] && workflow.readyToImplement && !task.rdRouted &&
      task.status !== 'in_progress' && !rdPatchAssignmentBlock(tasks, finding.id)) {
      plan.engineering.push({ task, finding, lastAttempt: lastAttempt.get(owner.id) || 0 });
    }
  }
  plan.assignments.sort((first, second) => priority(first.finding) - priority(second.finding));
  plan.engineering.sort((first, second) => first.lastAttempt - second.lastAttempt ||
    priority(first.finding) - priority(second.finding) ||
    (Date.parse(first.task.rdAttemptAt) || 0) - (Date.parse(second.task.rdAttemptAt) || 0) ||
    Date.parse(first.task.assignedAt) - Date.parse(second.task.assignedAt));
  plan.staffing = [...loads.values()].filter(gap => gap.unstaffed > 0 || gap.demand > WORKER_QUEUE_REVIEW_LIMIT);
  return plan;
}

async function persistDelegation() {
  const result = await flushOrg();
  if (!result.ok) throw new Error(result.error || 'R&D workforce changes could not be persisted.');
}

function advanceTriage(org, findings) {
  const receipts = [];
  for (const role of ['rd_triage_intake', 'rd_triage_evidence']) {
    const worker = org.members.find(member => member.agentFile === role && (!member.status || member.status === 'active'));
    const work = org.tasks
      .filter(task => worker && task.assigneeId === worker.id && findingId(task) && OPEN.has(task.status))
      .map(task => ({ task, finding: findings.find(item => item.id === findingId(task)) }))
      .filter(({ finding }) => finding && !['implemented', 'rejected'].includes(finding.status))
      .map(({ task, finding }) => ({
        task, finding, revision: JSON.stringify([finding.status, finding.statusUpdatedAt, finding.action,
          finding.revisedAction, finding.implementationFeedback, finding.engineerRefusedAtMs]),
      }))
      .filter(({ task, revision }) => task.rdTriage?.revision !== revision)
      .sort((first, second) => priority(first.finding) - priority(second.finding));
    const next = work[0];
    if (!next) continue;
    const { task, finding, revision } = next;
    const workflow = findingWorkflow(finding);
    const isDonation = finding.product === 'pcpitstop' && /donat|pay.what.you|gofundme/i.test(finding.title || '');
    const nextAction = isDonation ? 'CEO to consolidate this proposal around the existing GoFundMe.'
      : workflow.needsCeoReview ? 'CEO to review the scope and decide whether to approve, revise or close it.'
        : role === 'rd_triage_evidence' ? 'Verify the existing product behaviour or release receipt before deciding whether to close or implement.'
          : 'Confirm the scope is distinct and route it to the appropriate execution lane.';
    const at = new Date().toISOString();
    const receipt = { revision, at, lane: workflow.lane, proposedScope: finding.revisedAction || finding.action || null,
      lastFailure: finding.implementationFeedback || null, nextAction };
    updateTask(task.id, { rdTriage: receipt, status: 'in_progress', result: nextAction });
    receipts.push({ taskId: task.id, findingId: finding.id, owner: worker.name, lane: workflow.lane, nextAction });
  }
  return receipts;
}

export async function reviewRdWorkforce() {
  await Promise.all([primeOrg(), primeScout()]);
  const org = readOrg();
  const { findings } = readRdScout();
  const plan = planRdWorkforce(findings, org);
  for (const { task } of plan.scopeReviews) {
    if (task.rdIntent === 'feasibility') continue;
    updateTask(task.id, { rdIntent: 'feasibility', status: 'in_progress',
      result: 'Confirm the correct repository and accepted scope. Record the scope decision before creating a separate implementation assignment.' });
  }
  for (const { finding, owner, workflow } of plan.assignments) {
    const head = org.departments.find(department => department.id === owner.deptId)?.headId;
    assignTask({
      title: `[R&D ${finding.id}] ${finding.title}`,
      assigneeId: owner.id,
      assignedBy: head || 'genie',
      priority: finding.priority,
      taskType: owner.agentFile.startsWith('rd_triage_') ? 'rd_review' : 'rd_implementation',
      notes: [workflow.label, finding.revisedAction || finding.action, finding.ceoGuidance,
        finding.product === 'pcpitstop' ? 'Use the existing GoFundMe for donations. Route separate payment or prompt proposals to triage.' : '']
        .filter(Boolean).join('\n'),
    });
  }
  const requests = [];
  for (const gap of plan.staffing) {
    const triage = gap.role.startsWith('rd_triage_');
    const department = org.departments.find(candidate => candidate.id === gap.member?.deptId) ||
      org.departments.find(candidate => candidate.name === (triage ? 'Research & Intelligence' : 'Development & Products'));
    const head = org.members.find(member => member.id === department?.headId);
    const title = `[CEO staffing request] R&D ${gap.role}`;
    const notes = `Department head: ${head?.name || department?.name || 'unassigned'}. CEO decision requested. ${gap.unstaffed} finding(s) lack an available owner and ${gap.demand} require work in this lane. Review capacity and decide whether to reassign work or add a specialist.`;
    const openRequest = org.tasks.find(task => task.title === title && OPEN.has(task.status));
    let taskId = openRequest?.id;
    if (openRequest && openRequest.notes !== notes) updateTask(openRequest.id, { notes });
    if (!openRequest && head) {
      taskId = assignTask({ title, assigneeId: head.id, assignedBy: head.id, priority: 'high', notes }).id;
    }
    requests.push({ role: gap.role, taskId: taskId || null, head: head?.name || null, demand: gap.demand, unstaffed: gap.unstaffed });
  }
  const triage = advanceTriage(readOrg(), findings);
  await persistDelegation();
  return { open: plan.open, assigned: plan.assignments.length, conflicts: plan.conflicts, requests, triage, scopeReviews: plan.scopeReviews.length };
}

let engineeringBusy = false;

export async function runDelegatedRdEngineering() {
  if (engineeringBusy) return { status: 'skipped', applied: 0, note: 'A delegated engineering run is already in progress.' };
  engineeringBusy = true;
  try {
    await Promise.all([primeOrg(), primeScout()]);
    const { engineering } = planRdWorkforce(readRdScout().findings, readOrg());
    const next = engineering[0];
    if (!next) return { status: 'skipped', applied: 0, note: 'No delegated and CEO-approved engineering finding is eligible.' };
    const { finding, task } = next;
    updateTask(task.id, { rdAttemptAt: new Date().toISOString() });
    await persistDelegation();
    const result = await runAppEngineer({ productId: finding.product, findingId: finding.id });
    if (result.applied > 0 && result.findingId === finding.id) {
      updateTask(task.id, { status: 'in_progress', rdStage: 'release_pending',
        result: `${result.note} Release and acceptance evidence is required before this task can be closed.` });
    } else {
      updateTask(task.id, { status: 'blocked', result: result.note, rdRouted: result.routed === true });
    }
    await persistDelegation();
    return { ...result, taskId: task.id, assigneeId: task.assigneeId };
  } finally {
    engineeringBusy = false;
  }
}
