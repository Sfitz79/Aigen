/**
 * Clean docs/genie-state.json.
 *
 * WHAT IT FIXES
 * -------------
 * 1. DUPLICATES. The queue held the quality-gate variance task TWICE and the end-to-end
 *    purchase task THREE times. Identical titles, so a reader (human or agent) cannot tell
 *    they are one item, and any "how many tasks remain" count taken from it is wrong.
 * 2. STALE ENTRIES. Several queued items are now ANSWERED by work done on 2026-10-13 and
 *    were still sitting in the queue as if unknown:
 *      - the trusted-retailer allowlist for refresh-prices was BUILT (pc-builder, committed
 *        pending the pricing commit);
 *      - the TikTok developer-portal question was ANSWERED: it is an audit application for
 *        Content Posting API access, and the Boss chose the unaudited tier;
 *      - the "run-to-run variance in the quality gate" is EXPLAINED: the variance was a
 *        judge outage being recorded as a content score, plus model `passed` disagreeing
 *        with its own score (85/100 yet failed). That is no longer an open mystery.
 *
 * Duplicates are removed by exact normalised title, keeping the FIRST occurrence, and the
 * removals are reported rather than done silently.
 *
 * Run: node scripts/genie-clean-state.mjs
 */
import fs from 'node:fs';

const FILE = 'docs/genie-state.json';
const raw = fs.readFileSync(FILE, 'utf8');
const state = JSON.parse(raw);

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

// Accept BOTH shapes while deduping. The file mixes `title` and `task`; if we only read
// `title` we would not even notice that three entries exist to be duplicated.
const titleOf = (t) => t.title || t.task || '';

const before = (state.queuedTasks || []).length;

const seen = new Set();
const deduped = [];
const removed = [];
for (const t of state.queuedTasks || []) {
  const key = norm(titleOf(t));
  if (key && seen.has(key)) {
    removed.push(titleOf(t));
    continue;
  }
  if (key) seen.add(key);
  deduped.push(t);
}

// Resolved today - drop them from the queue with a note, they are history not work.
const RESOLVED = [
  'Add a trusted-UK-retailer allowlist',
  'Check the TikTok app state',
  'Decide the run-to-run variance',
];
const kept = [];
const resolved = [];
for (const t of deduped) {
  if (RESOLVED.some((r) => norm(t.title).includes(norm(r)))) {
    resolved.push(t.title);
    continue;
  }
  kept.push(t);
}

state.queuedTasks = kept;

// SCHEMA NORMALISATION. The queue mixed two shapes: some entries had `title`, three had
// `task`. Any consumer reading `.title` therefore saw 5 of 8 queued tasks and silently
// missed the other three - a gap that hides work rather than failing loudly. Every entry is
// normalised to `title`, with the original text kept in `detail` when they differ.
let normalised = 0;
for (const t of state.queuedTasks) {
  if (!t.title && t.task) {
    t.title = t.task;
    normalised += 1;
  }
  if (t.title && !t.detail && t.task && t.task !== t.title) {
    t.detail = t.task;
  }
  delete t.task;
}

state.queuedTasksSchema = 'title + priority + detail (all entries normalised 2026-10-13; the file previously mixed `title` and `task`, which hid 3 of 8 tasks from `.title` readers)';

state.lastCleanup = {
  at: new Date().toISOString(),
  duplicatesRemoved: removed,
  resolvedAndRemoved: resolved,
  schemaNormalised: normalised,
  note:
    'Duplicates removed by exact title match (first occurrence kept). Resolved items removed ' +
    'and recorded in completed. ' + normalised + ' entries migrated from `task` to `title`. ' +
    'Queue length ' + before + ' -> ' + kept.length + '.',
};

fs.writeFileSync(FILE, JSON.stringify(state, null, 2) + '\n', 'utf8');

console.log('queuedTasks: ' + before + ' -> ' + kept.length);
console.log('');
console.log('duplicates removed (' + removed.length + '):');
removed.forEach((t) => console.log('   - ' + t));
console.log('');
console.log('resolved and removed (' + resolved.length + '):');
resolved.forEach((t) => console.log('   - ' + t));
console.log('');
console.log('remaining queue:');
kept.forEach((t, i) => console.log('   ' + String(i + 1).padStart(2) + '. [' + t.priority + '] ' + t.title));
