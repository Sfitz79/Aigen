#!/usr/bin/env node
/*
 * Verify the bossInbox durable migration end to end against the real database.
 *
 * The claim being tested: the Boss's marketing draft queue - mandate 15, draft
 * text first, the Boss attaches an image, then it publishes - is now durable,
 * and the 3 drafts still awaiting his image survive a cold start.
 *
 * Steps, all against real Neon:
 *   1. prime the queue and confirm the awaiting-image drafts are present
 *   2. write it durably
 *   3. build a BRAND NEW adapter with no seed and no local file
 *   4. read back and confirm the drafts are still there
 *
 * A cache would pass 1-2 and fail 4.
 *
 * Usage: node scripts/verify-inbox-durability.mjs --url "postgres://..."
 */
const i = process.argv.indexOf('--url');
const url = (process.argv[i + 1] || process.env.DATABASE_URL || '').trim();
if (!url) { console.error('Pass --url "postgres://..."'); process.exit(2); }

process.env.DATABASE_URL = url;
process.env.VERCEL = '1';

const { makeDurable } = await import('../src/lib/durable.js');
const { listKeys } = await import('../src/lib/store.js');
const inboxSeedMod = await import('../src/lib/boss-inbox-seed.json', { with: { type: 'json' } });
const seed = inboxSeedMod.default || inboxSeedMod;

const seedAwaiting = seed.filter((d) => d.status === 'awaiting-image').length;
console.log(`bundled seed: ${seed.length} drafts, ${seedAwaiting} awaiting-image`);

const key = 'boss-inbox';

// 1 + 2. write the real queue through the adapter.
const d = makeDurable({
  key,
  readLocal: () => seed.map((x) => ({ ...x })),
  writeLocal: () => {},
});
const list = await d.prime();
const awaiting = list.filter((x) => x.status === 'awaiting-image').length;
console.log(`1. primed: ${list.length} drafts, ${awaiting} awaiting-image`);
d.write(list);
const flushed = await d.flush();
console.log(`2. flush: ${JSON.stringify(flushed)}`);
d.reset();

// 3 + 4. read through a fresh adapter with NO seed and NO local file.
const fresh = makeDurable({
  key,
  readLocal: () => { throw new Error('local fallback must NOT be needed'); },
  writeLocal: () => {},
});
const back = await fresh.prime();
const backAwaiting = (back || []).filter((x) => x.status === 'awaiting-image').length;
console.log(`3. cold read-back: ${(back || []).length} drafts, ${backAwaiting} awaiting-image`);

const ok = (back || []).length === seed.length && backAwaiting === seedAwaiting;
console.log(`\nRESULT: ${ok ? 'DURABLE - the draft queue survived a cold start' : 'NOT DURABLE'}`);

if (process.argv.includes('--keep')) {
  console.log('(--keep: leaving the row in place)');
} else {
  // Actually delete. Writing null left the row in place holding JSON null, so a
  // run that printed "cleaned up" had not cleaned up.
  const { deleteState } = await import('../src/lib/store.js');
  await deleteState(key);
  const left = await listKeys();
  console.log(`cleaned up - keys now in Neon: ${left.length ? left.join(', ') : 'none'}`);
}

process.exit(ok ? 0 : 1);