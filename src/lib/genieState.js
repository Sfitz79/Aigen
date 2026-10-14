import fs from 'node:fs';
import path from 'node:path';

const STATE_FILE = () => path.join(process.cwd(), 'docs', 'genie-state.json');

function normaliseTask(task) {
  if (typeof task === 'string') return { title: task };
  if (!task || typeof task !== 'object' || Array.isArray(task)) return { title: String(task || '(untitled task)') };
  return { ...task, title: String(task.title || task.task || task.name || '(untitled task)') };
}

export function normaliseGenieState(state = {}) {
  const currentFocus = Array.isArray(state.currentFocus) ? state.currentFocus[0] : state.currentFocus;
  const completedTasks = Array.isArray(state.completedTasks) && state.completedTasks.length
    ? state.completedTasks
    : (Array.isArray(state.completed) ? state.completed : []).map((task) => normaliseTask(task));

  return {
    ...state,
    currentFocus: currentFocus && typeof currentFocus === 'object' ? currentFocus : {},
    activeTasks: (Array.isArray(state.activeTasks) ? state.activeTasks : []).map(normaliseTask),
    queuedTasks: (Array.isArray(state.queuedTasks) ? state.queuedTasks : []).map(normaliseTask),
    completedTasks: completedTasks.map(normaliseTask),
  };
}

export function readGenieState() {
  try {
    const raw = fs.readFileSync(STATE_FILE(), 'utf8');
    return normaliseGenieState(JSON.parse(raw.replace(/^\uFEFF/, '')));
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.error(`[genie-state] Failed to read ${STATE_FILE()}: ${error?.message || error}`);
    }
    return normaliseGenieState({});
  }
}

export function genieStateContext() {
  let raw;
  try {
    raw = fs.readFileSync(STATE_FILE(), 'utf8');
  } catch (error) {
    console.error(`[genie-state] Cannot load business state for Genie chat: ${error?.message || error}`);
    return `\n\n=== BUSINESS STATE UNAVAILABLE ===\nThe current business state could not be read (${error?.message || error}). Do not claim to have resumed state or use stale values from memory.`;
  }

  let state;
  try {
    state = normaliseGenieState(JSON.parse(raw.replace(/^\uFEFF/, '')));
  } catch (error) {
    console.error(`[genie-state] Invalid JSON in ${STATE_FILE()}: ${error?.message || error}`);
    return `\n\n=== BUSINESS STATE INVALID ===\nThe state file could not be parsed (${error?.message || error}). Do not claim to have resumed state or use stale values from memory.`;
  }

  const focus = state.currentFocus?.task
    ? `Current focus (${state.currentFocus.priority || 'unranked'}, ${state.currentFocus.project || 'unspecified project'}): ${state.currentFocus.task}${state.currentFocus.nextStep ? `\nNext step: ${state.currentFocus.nextStep}` : ''}${state.currentFocus.notes ? `\nContext: ${String(state.currentFocus.notes).slice(0, 1000)}` : ''}`
    : 'No current focus is recorded.';
  const active = state.activeTasks.slice(0, 6).map((task) => `- [${task.priority || 'unranked'}] ${task.title}${task.nextStep ? `\n  Next: ${task.nextStep}` : ''}`).join('\n') || '- None recorded.';
  const queued = state.queuedTasks.slice(0, 8).map((task) => `- [${task.priority || 'unranked'}] ${task.title}${task.detail || task.notes ? `\n  Details: ${String(task.detail || task.notes).slice(0, 700)}` : ''}`).join('\n') || '- None recorded.';

  return `\n\n=== PERSISTED BUSINESS STATE (review freshness before acting; never treat old entries as live verification) ===\nState last updated: ${state.lastUpdated || 'unknown'}. Session: ${state.session?.id || 'unknown'}.\n${focus}\nActive tasks:\n${active}\nQueued work:\n${queued}\nUse current tools to verify whether old tasks remain open before changing business data or reporting status.`;
}
