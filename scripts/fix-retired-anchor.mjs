/**
 * ONE-SHOT REPAIR (2026-10-11) - rewrites the RETIRED GBP 1,416.88 anchor out
 * of the live Boss Inbox draft queue.
 *
 * WHY THIS IS NEEDED: src/lib/boss-inbox-seed.json is only the cold-start
 * fallback. The queue the Boss actually sees comes from .local/boss-inbox.json,
 * which was seeded from the same file and still carries the retired anchor.
 * Every draft generated from it quotes a price that
 * public/content/verified-market-facts.json explicitly forbids, so the quality
 * gate blocks 100% of approves - a revenue lane that can never run.
 *
 * SAFETY: this never invents copy. For each affected draft it copies the
 * corrected topic/message/specs VERBATIM from the seed file by draft id, and
 * leaves every runtime field (status, imageUrl, videoUrl, approvedAt,
 * dismissedAt, createdAt, scheduledAt) untouched. A timestamped backup is
 * written before anything is saved. Dry-run by default.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/fix-retired-anchor.mjs [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import inboxSeed from '../src/lib/boss-inbox-seed.json' with { type: 'json' };

const INBOX = path.join(process.cwd(), '.local', 'boss-inbox.json');
const APPLY = process.argv.includes('--apply');
const RETIRED = /1,416\.88|1416\.88|RTX 3060 V2 OC|Core Ultra 5 225F/;

if (!fs.existsSync(INBOX)) {
  console.log(`No live queue at ${INBOX} - the seed fallback is already the live data. Nothing to do.`);
  process.exit(0);
}

const live = JSON.parse(fs.readFileSync(INBOX, 'utf8').replace(/^\uFEFF/, ''));
if (!Array.isArray(live)) {
  console.log('Live queue is not an array - refusing to touch it.');
  process.exit(1);
}

const seedById = new Map(inboxSeed.map((d) => [d.id, d]));
const patched = live.map((d) => {
  const haystack = `${d.topic || ''}\n${d.message || ''}\n${d.specs || ''}`;
  if (!RETIRED.test(haystack)) return { draft: d, changed: false };
  const seed = seedById.get(d.id);
  if (!seed) return { draft: d, changed: false, skipped: 'no seed row for this id' };
  const next = {
    ...d,
    topic: seed.topic,
    message: seed.message,
    specs: seed.specs,
  };
  return { draft: next, changed: true };
});

const changed = patched.filter((p) => p.changed);
console.log(`mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}   drafts=${live.length}   needingRepair=${changed.length}`);
for (const p of changed) {
  console.log(`  repair ${p.draft.id} (status=${p.draft.status})`);
  if (p.skipped) console.log(`    SKIPPED: ${p.skipped}`);
}
for (const p of patched.filter((x) => x.skipped)) {
  console.log(`  UNPATCHABLE ${p.draft.id}: ${p.skipped}`);
}

if (!APPLY) {
  console.log('\nDry run only. Re-run with --apply to write.');
  process.exit(0);
}
if (!changed.length) {
  console.log('Nothing to write.');
  process.exit(0);
}

const backup = `${INBOX}.pre-anchor-fix-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
fs.copyFileSync(INBOX, backup);
fs.writeFileSync(INBOX, JSON.stringify(changed.map((p) => p.draft), null, 2), 'utf8');
console.log(`\nWrote ${changed.length} repaired drafts.`);
console.log(`Backup: ${backup}`);

const stillStale = changed.filter((p) => RETIRED.test(`${p.draft.topic}\n${p.draft.message}\n${p.draft.specs}`));
console.log(`Post-write check: ${stillStale.length} drafts still referencing the retired anchor${stillStale.length ? ' (UNEXPECTED)' : ' - clean'}.`);