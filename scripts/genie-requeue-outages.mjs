/**
 * Re-queue posts that were blocked by a WORKER INTEGRITY OUTAGE rather than by a content
 * judgement.
 *
 * WHY THIS IS A DRY RUN BY DEFAULT
 * --------------------------------
 * This writes to a LIVE publish queue that posts to the Boss's real Facebook and Instagram
 * followers. Re-queueing nine posts at once is not a reversible no-op, so the script refuses
 * to act unless --apply is passed, and prints exactly what it would do first.
 *
 * WHAT COUNTS AS AN OUTAGE
 * ------------------------
 * The gate produces score 0 from exactly one branch: the local Ollama judge returned nothing
 * usable. The real failure string is therefore one of:
 *   "Worker integrity test failed (0/100)"
 *   "Fail-closed: the worker integrity test could not run"
 * A post carrying any OTHER score (65, 70, 75, 85...) was judged by a working judge and is a
 * genuine content rejection. Those are NOT touched - re-queueing them would be overriding
 * the editorial gate, which is not this script's job.
 *
 * MEASURED 2026-10-13 on the live queue (82 entries, 45 errors, 26 integrity-related):
 *   10 posts are genuine outages. 9 are Facebook/Instagram WITH media. 1 is X with no media.
 *
 * Usage (inside the container):
 *   node /app/scripts/genie-requeue-outages.mjs            # dry run, changes nothing
 *   node /app/scripts/genie-requeue-outages.mjs --apply    # actually re-queue
 */
import fs from 'node:fs';
import path from 'node:path';

const LIVE = '/app/.local/schedule.json';
const BACKUP = `/app/.local/schedule.backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
const APPLY = process.argv.includes('--apply');

// A platform that cannot work right now must NOT be re-queued, or we just generate a
// second identical failure and pretend we made progress.
const BLOCKED_PLATFORM = {
  x: 'X has no user access token (app-only read token). Cannot post until X is connected in Studio -> Social.',
};

const OUTAGE = /integrity test failed \(0\/100\)|could not run/i;

if (!fs.existsSync(LIVE)) {
  console.error(`FAIL: ${LIVE} not found. Refusing to guess where the live queue is.`);
  process.exit(1);
}

const raw = fs.readFileSync(LIVE, 'utf8');
const parsed = JSON.parse(raw);
const list = Array.isArray(parsed) ? parsed : parsed.posts || [];

console.log(`Live queue: ${LIVE}`);
console.log(`Entries:    ${list.length}`);
console.log(`Mode:       ${APPLY ? 'APPLY (will write)' : 'DRY RUN (nothing will change)'}`);
console.log('');

const outage = [];
const skipped = [];
const genuineRejections = [];

for (const item of list) {
  const err = String(item?.error || '');
  if (!OUTAGE.test(err)) {
    if (/integrity test failed/i.test(err)) genuineRejections.push(item);
    continue;
  }

  const platforms = Array.isArray(item.platforms) ? item.platforms : [];
  const blocked = platforms.filter((p) => BLOCKED_PLATFORM[String(p).toLowerCase()]);
  const hasMedia = Boolean(item.imageUrl || item.videoUrl);

  if (blocked.length) {
    skipped.push({ item, why: `platform not usable: ${BLOCKED_PLATFORM[blocked[0].toLowerCase()]}` });
  } else if (!hasMedia) {
    skipped.push({ item, why: 'no media attached and the target platforms show media' });
  } else {
    outage.push(item);
  }
}

console.log(`GENUINE CONTENT REJECTIONS (judge ran, scored below threshold) - NOT touched: ${genuineRejections.length}`);
genuineRejections.slice(0, 6).forEach((it) => {
  const m = String(it.error).match(/\((\d+)\/100\)/);
  console.log(`   ${it.id}  score=${m ? m[1] : '?'}`);
});
if (genuineRejections.length > 6) console.log(`   ... and ${genuineRejections.length - 6} more`);
console.log('');

console.log(`RE-QUEUEABLE (outage, platform works, media present): ${outage.length}`);
outage.forEach((it) => {
  console.log(`   ${it.id}  ${JSON.stringify(it.platforms)}  was=${it.scheduledFor}`);
});
console.log('');

console.log(`SKIPPED (outage, but cannot succeed yet): ${skipped.length}`);
skipped.forEach((s) => console.log(`   ${s.item.id}  - ${s.why}`));
console.log('');

if (!APPLY) {
  console.log('DRY RUN complete. Nothing was written.');
  console.log('Re-run with --apply to re-queue the list above.');
  process.exit(0);
}

if (!outage.length) {
  console.log('Nothing re-queueable. No write performed.');
  process.exit(0);
}

fs.writeFileSync(BACKUP, raw, 'utf8');
console.log(`Backup written: ${BACKUP}`);

let n = 0;
for (const item of outage) {
  item.status = 'pending';
  item.error = '';
  item.requeuedAt = new Date().toISOString();
  item.requeueReason = 'worker integrity outage (judge unavailable), not a content rejection';
  // Clear the in-flight markers so the publisher does not treat this as still running.
  delete item.publishingStartedAt;
  delete item.platformResults;
  n += 1;
}

const out = Array.isArray(parsed) ? outage.length && list : list;
fs.writeFileSync(LIVE, JSON.stringify(Array.isArray(parsed) ? out : { ...parsed, posts: out }, null, 2), 'utf8');
console.log(`Re-queued ${n} post(s). They will publish on the next scheduler tick.`);
