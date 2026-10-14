import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normaliseGenieState } from '../src/lib/genieState.js';

const fileState = JSON.parse(fs.readFileSync('docs/genie-state.json', 'utf8').replace(/^\uFEFF/, ''));
const brief = fs.readFileSync('docs/genie-state-brief.md', 'utf8').replace(/\r\n/g, '\n');
const state = normaliseGenieState(fileState);

assert.equal(Array.isArray(state.currentFocus), false, 'currentFocus must be one object');
assert.equal(typeof state.nextStep, 'string', 'nextStep must be one string');
assert.ok(!state.environment?.studio?.includes('CANNOT see product code'), 'studio environment must not retain the retracted product-visibility blocker');
assert.ok(state.currentFocus.task, 'currentFocus must name its task');
assert.ok(state.currentFocus.nextStep, 'currentFocus must name its next step');
assert.ok(['active', 'paused', 'completed', 'interrupted'].includes(state.session.status), 'session.status must use the documented enum');
assert.ok(state.activeTasks.every((task) => task.title), 'every active task must have a title');
assert.ok(state.queuedTasks.every((task) => task.title), 'every queued task must have a title');
assert.ok(state.completedTasks.length, 'completed history must be exposed to consumers');
assert.ok(brief.includes(`State last written:** ${state.lastUpdated}`), 'generated brief timestamp must match structured state');
assert.ok(brief.includes(state.currentFocus.task.slice(0, 80)), 'generated brief must reflect the current focus');

const legacy = normaliseGenieState({
  currentFocus: [{ task: 'Legacy focus', project: 'test' }],
  activeTasks: [{ task: 'Legacy active task' }],
  queuedTasks: [{ title: 'Legacy queued task' }],
  completed: ['Legacy completed task'],
  session: { status: 'old status text' },
});
assert.equal(legacy.currentFocus.task, 'Legacy focus');
assert.equal(legacy.activeTasks[0].title, 'Legacy active task');
assert.equal(legacy.completedTasks[0].title, 'Legacy completed task');

const queueSection = brief.split('## Queued Tasks (open)\n')[1]?.split('\n## ')[0] || '';
for (const task of state.queuedTasks) {
  assert.ok(queueSection.includes(task.title.slice(0, 80)), `generated brief is missing queued task "${task.title.slice(0, 80)}"`);
}

console.log(`PASS: Genie state schema, legacy normalisation, and brief freshness (${state.activeTasks.length} active, ${state.queuedTasks.length} queued).`);
