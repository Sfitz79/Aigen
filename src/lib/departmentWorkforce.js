import { listAgents } from './agents.js';
import { assignTask, flushOrg, primeOrg, readOrg, updateTask } from './orgHierarchy.js';

export const WORKER_QUEUE_REVIEW_LIMIT = 5;

const activeTask = (task) => ['assigned', 'in_progress', 'blocked'].includes(task.status);
const normalise = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function departmentWorkload(org, savedAgents) {
  const executable = new Set(savedAgents.flatMap(agent => [normalise(agent.id), normalise(agent.name)]).filter(Boolean));
  const hasAgent = (member) => !!member && [member.agentFile, member.name].some(name => executable.has(normalise(name)));
  const activeMembers = org.members.filter(member => !member.status || member.status === 'active');
  const work = org.tasks.filter(task => activeTask(task) && !task.title.startsWith('[CEO staffing request]') &&
    !['staffing-decision', 'function', 'department-review'].includes(task.accountability?.kind));
  return org.departments.map(department => {
    const head = activeMembers.find(member => member.id === department.headId);
    const workers = activeMembers.filter(member => member.deptId === department.id && member.level === 'worker');
    const tasks = work.filter(task => task.deptId === department.id);
    const runnableWorkers = workers.filter(hasAgent);
    const assignedToWorker = (task) => runnableWorkers.some(worker => worker.id === task.assigneeId);
    const blocked = tasks.filter(task => task.status === 'blocked').length;
    const needsOwner = tasks.filter(task => !activeMembers.some(member => member.id === task.assigneeId)).length;
    const withoutWorkerAgent = tasks.filter(task => task.status === 'assigned' && !assignedToWorker(task)).length;
    const busyWorkers = runnableWorkers.filter(worker => tasks.some(task => task.assigneeId === worker.id));
    const requests = [];
    if (needsOwner) requests.push('Reassign work whose owner is inactive or missing.');
    if (withoutWorkerAgent) requests.push('Check which assignments need an executable worker or a department runner.');
    if (runnableWorkers.length > 0 && tasks.length - blocked > runnableWorkers.length * WORKER_QUEUE_REVIEW_LIMIT && busyWorkers.length === runnableWorkers.length) {
      requests.push('Review capacity with the CEO and choose between reassignment and adding a specialist.');
    }
    return {
      department: department.name, head: head?.name || null, headHasAgent: hasAgent(head),
      outstanding: tasks.length, blocked, needsOwner, withoutWorkerAgent, workers: workers.length,
      workersWithAgent: runnableWorkers.length, requests,
    };
  });
}

export async function reviewDepartmentWorkload() {
  await primeOrg();
  const org = readOrg();
  const agents = listAgents();
  const report = departmentWorkload(org, agents);
  const general = departmentWorkload({
    ...org, tasks: org.tasks.filter(task => !task.title.startsWith('[R&D ')),
  }, agents);
  for (const entry of general) {
    if (!entry.requests.length) continue;
    const department = org.departments.find(candidate => candidate.name === entry.department);
    const head = org.members.find(member => member.id === department?.headId && (!member.status || member.status === 'active'));
    const summary = report.find(candidate => candidate.department === entry.department);
    if (!head) {
      summary.requestRouting = 'CEO review required because the department has no active head.';
      continue;
    }
    const title = `[CEO staffing request] ${entry.department}`;
    const notes = `Department head: ${head.name}. CEO decision requested. ${entry.requests.join(' ')} Open: ${entry.outstanding}. Blocked: ${entry.blocked}. Tasks without a worker agent: ${entry.withoutWorkerAgent}.`;
    const existing = org.tasks.find(task => task.title === title && activeTask(task));
    if (existing && existing.notes !== notes) updateTask(existing.id, { notes });
    summary.requestTaskId = existing?.id || assignTask({
      title, notes, priority: 'high', assigneeId: head.id, assignedBy: head.id,
    }).id;
  }
  const storage = await flushOrg();
  if (!storage.ok) throw new Error(storage.error || 'Department staffing requests could not be persisted.');
  return report;
}
