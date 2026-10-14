import fs from 'node:fs';
import path from 'node:path';

const file = path.join(process.cwd(), 'docs', 'genie-state.json');
const apply = process.argv.includes('--apply');
const raw = fs.readFileSync(file, 'utf8');
const state = JSON.parse(raw.replace(/^\uFEFF/, ''));

if (!state || typeof state !== 'object' || Array.isArray(state)) {
  throw new Error('Genie state must be a JSON object.');
}

const changes = [];
if (Array.isArray(state.currentFocus)) {
  if (state.currentFocus.length > 1) state.focusHistory = state.currentFocus.slice(1);
  state.currentFocus = state.currentFocus[0] || {};
  changes.push('currentFocus array -> object (additional entries preserved in focusHistory)');
}

state.currentFocus = state.currentFocus && typeof state.currentFocus === 'object' && !Array.isArray(state.currentFocus)
  ? state.currentFocus
  : {};
if (!state.currentFocus.nextStep) {
  state.currentFocus.nextStep = 'Revalidate this focus and the queued work against current live evidence before continuing.';
  changes.push('added an explicit current-focus verification step');
}

if (Array.isArray(state.activeTasks)) {
  for (const task of state.activeTasks) {
    if (!task || typeof task !== 'object' || Array.isArray(task)) continue;
    if (!task.title && task.task) {
      task.title = task.task;
      changes.push('normalised active task title');
    }
    if (task.task) delete task.task;
  }
}

if (Array.isArray(state.nextStep)) {
  state.nextStepsHistory = state.nextStep;
  state.nextStep = state.currentFocus.nextStep;
  changes.push(`archived ${state.nextStepsHistory.length} historical nextStep entries and set a single nextStep`);
}

if (!state.session || typeof state.session !== 'object' || Array.isArray(state.session)) state.session = {};
if (!['active', 'paused', 'completed', 'interrupted'].includes(state.session.status)) {
  if (typeof state.session.status === 'string' && state.session.status.trim()) {
    state.session.summary = state.session.status;
  }
  state.session.status = 'active';
  changes.push('normalised session status and preserved the old status text as session.summary');
}

if (typeof state.environment?.studio === 'string') {
  const correctedStudio = state.environment.studio.replace(
    /NOTE - the studio app-engineer CANNOT see product code:[\s\S]*?(?=RECREATED 2026-10-11)/,
    'RETRACTED 2026-10-11: the product-code visibility blocker was resolved by the mount below. ',
  );
  if (correctedStudio !== state.environment.studio) {
    state.environment.studio = correctedStudio;
    changes.push('retracted the superseded studio product-visibility blocker');
  }
}

if (apply) {
  const backupDir = path.join(process.cwd(), '.local', 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(backupDir, `genie-state-before-normalise-${stamp}.json`);
  fs.copyFileSync(file, backup);
  const now = new Date().toISOString();
  state.lastUpdated = now;
  state.session.updatedAt = now;
  state.session.lastActivity = now;
  fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  console.log(`Applied ${changes.length} state normalisations.`);
  console.log(`Backup: ${backup}`);
} else {
  console.log('DRY RUN - no files changed.');
  changes.forEach((change) => console.log(`- ${change}`));
}
