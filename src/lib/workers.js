import { dataFile } from './config.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const STATE_FILE = dataFile('workers.json');

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8').replace(/^\uFEFF/, '')) || {};
  } catch {
    return {};
  }
}

function writeState(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.warn('[workers] failed to persist state:', err?.message);
  }
}

export function readWorkers() {
  return readState().workers || [];
}

export function writeWorkers(workers) {
  const state = readState();
  state.workers = workers;
  state.updatedAt = new Date().toISOString();
  writeState(state);
}

export function readGoals() {
  return readState().goals || [];
}

export function writeGoals(goals) {
  const state = readState();
  state.goals = goals;
  state.updatedAt = new Date().toISOString();
  writeState(state);
}

export function readLedger() {
  return readState().ledger || [];
}

export function writeLedger(ledger) {
  const state = readState();
  state.ledger = ledger;
  state.updatedAt = new Date().toISOString();
  writeState(state);
}

export function logLedger(entry) {
  const ledger = readLedger();
  ledger.unshift({
    id: crypto.randomBytes(6).toString('hex'),
    at: new Date().toISOString(),
    ...entry,
  });
  writeLedger(ledger.slice(0, 100));
}

export function createWorker({ name, role, focus = '', tools = [], goalId = '' }) {
  const workers = readWorkers();
  const id = `wk-${crypto.randomBytes(4).toString('hex')}`;
  const worker = {
    id,
    name: String(name || 'unnamed worker').trim(),
    role: String(role || 'specialist').trim(),
    focus: String(focus || '').trim(),
    tools: Array.isArray(tools) ? tools : [],
    goalId: String(goalId || ''),
    status: 'active',
    runs: 0,
    lastRunAt: null,
    createdAt: new Date().toISOString(),
  };
  workers.push(worker);
  writeWorkers(workers);
  logLedger({ kind: 'worker', action: 'create', name: worker.name, role: worker.role });
  return worker;
}

export function updateWorker(id, patch = {}) {
  const workers = readWorkers();
  const idx = workers.findIndex((w) => w.id === id);
  if (idx === -1) return null;
  const before = workers[idx];
  workers[idx] = { ...workers[idx], ...patch, updatedAt: new Date().toISOString() };
  writeWorkers(workers);
  logLedger({ kind: 'worker', action: 'update', name: workers[idx].name });
  return { before, after: workers[idx] };
}

export function deleteWorker(id) {
  const workers = readWorkers();
  const idx = workers.findIndex((w) => w.id === id);
  if (idx === -1) return false;
  const [removed] = workers.splice(idx, 1);
  writeWorkers(workers);
  logLedger({ kind: 'worker', action: 'delete', name: removed.name });
  return true;
}

export function markWorkerRun(id) {
  const workers = readWorkers();
  const idx = workers.findIndex((w) => w.id === id);
  if (idx === -1) return null;
  workers[idx] = { ...workers[idx], runs: (workers[idx].runs || 0) + 1, lastRunAt: new Date().toISOString() };
  writeWorkers(workers);
  return workers[idx];
}

export function createGoal({ goal, metric = '', target, deadline = '', priority = 'medium', owner = 'genie', dept = '' }) {
  const goals = readGoals();
  const id = `goal-${crypto.randomBytes(4).toString('hex')}`;
  const g = {
    id,
    goal: String(goal || '').trim(),
    metric: String(metric || '').trim(),
    target: target === '' || target === undefined || target === null ? null : Number(target),
    current: 0,
    deadline: String(deadline || ''),
    priority: String(priority || 'medium'),
    owner: String(owner || 'genie'),
    dept: String(dept || ''),
    status: 'active', // active | met | behind | dropped
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  goals.push(g);
  writeGoals(goals);
  logLedger({ kind: 'goal', action: 'create', goal: g.goal, target: g.target });
  return g;
}

export function updateGoal(id, patch = {}) {
  const goals = readGoals();
  const idx = goals.findIndex((g) => g.id === id);
  if (idx === -1) return null;
  const before = goals[idx];
  goals[idx] = { ...goals[idx], ...patch, current: patch.current !== undefined ? Number(patch.current) : goals[idx].current, updatedAt: new Date().toISOString() };
  if (goals[idx].target !== null && Number(goals[idx].target) > 0 && goals[idx].current >= goals[idx].target) {
    goals[idx].status = 'met';
  }
  if (goals[idx].deadline && goals[idx].status === 'active' && new Date(goals[idx].deadline).getTime() < Date.now()) {
    goals[idx].status = 'behind';
  }
  writeGoals(goals);
  logLedger({ kind: 'goal', action: 'update', goal: goals[idx].goal, current: goals[idx].current });
  return { before, after: goals[idx] };
}

export function goalSummary() {
  const goals = readGoals();
  const counts = goals.reduce((acc, g) => {
    acc[g.status] = (acc[g.status] || 0) + 1;
    return acc;
  }, {});
  return {
    total: goals.length,
    active: counts.active || 0,
    met: counts.met || 0,
    behind: counts.behind || 0,
    dropped: counts.dropped || 0,
    goals,
  };
}

export function workerSummary() {
  const workers = readWorkers();
  return {
    total: workers.length,
    active: workers.filter((w) => w.status === 'active').length,
    totalRuns: workers.reduce((acc, w) => acc + (w.runs || 0), 0),
    workers,
  };
}

export function workforceContext() {
  const w = workerSummary();
  const g = goalSummary();
  const ledger = readLedger().slice(0, 20);
  const parts = [];
  if (w.workers.length) {
    parts.push(`ACTIVE WORKERS (${w.workers.length}):\n${w.workers.map((wk) => `- ${wk.name} (${wk.role}) — ${wk.focus || 'general'} — ${wk.runs} runs, ${wk.status}`).join('\n')}`);
  }
  if (g.goals.length) {
    parts.push(`GOALS & ACCOUNTABILITY (${g.total} goals, ${g.active} active, ${g.met} met, ${g.behind} behind):\n${g.goals.filter((x) => x.status !== 'dropped').map((x) => `- [${x.priority}] ${x.goal} — ${x.current}/${x.target ?? 'n/a'} ${x.metric} — ${x.status}${x.deadline ? ` (by ${x.deadline})` : ''}`).join('\n')}`);
  }
  if (ledger.length) {
    parts.push(`RECENT WORKFORCE ACTIVITY:\n${ledger.slice(0, 10).map((l) => `- ${l.at.slice(0, 16).replace('T', ' ')}: ${l.action} ${l.name || l.goal || l.topic || ''}`).join('\n')}`);
  }
  if (!parts.length) return '';
  return `\n\n=== YOUR 24/7 WORKFORCE & GOALS (you are accountable for these) ===\n${parts.join('\n\n')}`;
}
