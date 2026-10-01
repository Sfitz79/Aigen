#!/usr/bin/env node
/*
 * Seed the outreach outbox from local state into Neon.
 *
 * WHY THIS EXISTS, measured 2026-10-01: the Owner Portal's "Send approved queue"
 * did nothing, and reported `ok:true, attempted:0`. Not a broken button - an
 * EMPTY queue. Production showed ready=0 / readyItems=0 while the local machine
 * held 120 items of which 50 were status=ready. The outbox lived in an ephemeral
 * per-instance path, so on Vercel it was empty every time.
 *
 * 50 ready outreach items is live sales pipeline, so this is revenue, not
 * housekeeping. Nothing is SENT by seeding - items keep their status and still
 * require the Boss to send them, which preserves the draft-first mandate.
 *
 * Idempotent: --force overwrites, otherwise an existing key is left alone.
 *
 * Usage: node scripts/seed-outreach.mjs --url "postgres://..." [--force]
 */
const i = process.argv.indexOf('--url');
const url = (process.argv[i + 1] || process.env.DATABASE_URL || '').trim();
if (!url) { console.error('Pass --url "postgres://..." or set DATABASE_URL.'); process.exit(2); }
const force = process.argv.includes('--force');

process.env.DATABASE_URL = url;
process.env.VERCEL = '1';
process.env.AIGEN_DATA_DIR = process.env.AIGEN_DATA_DIR || process.cwd() + '/.local';

const fs = await import('node:fs');
const { writeState, readState, listKeys } = await import('../src/lib/store.js');

const local = JSON.parse(fs.readFileSync('.local/outreach.json', 'utf8').replace(/^\uFEFF/, ''));
const items = Array.isArray(local) ? local : local.items || [];
const byStatus = {};
for (const it of items) byStatus[it.status] = (byStatus[it.status] || 0) + 1;

console.log(`local outbox: ${items.length} item(s)`);
console.log(`  by status : ${Object.entries(byStatus).map(([k, v]) => `${k}=${v}`).join(', ')}`);

const existing = await listKeys();
if (existing.includes('outreach') && !force) {
  console.log('outreach already in Neon - left alone (use --force to overwrite).');
  const cur = await readState('outreach');
  const ci = Array.isArray(cur) ? cur : cur?.items || [];
  const cs = {};
  for (const it of ci) cs[it.status] = (cs[it.status] || 0) + 1;
  console.log(`  currently in Neon: ${ci.length} item(s), by status ${Object.entries(cs).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  process.exit(0);
}

// Normalise to the same shape readOutreachState() expects.
const payload = { items, updatedAt: local.updatedAt || new Date().toISOString() };
await writeState('outreach', payload);

const back = await readState('outreach');
const bItems = Array.isArray(back) ? back : back?.items || [];
const bStatus = {};
for (const it of bItems) bStatus[it.status] = (bStatus[it.status] || 0) + 1;

console.log('\nseeded. read back from Neon:');
console.log(`  ${bItems.length} item(s), by status ${Object.entries(bStatus).map(([k, v]) => `${k}=${v}`).join(', ')}`);
console.log(`  matches local: ${bItems.length === items.length ? 'YES' : 'NO (' + bItems.length + ' vs ' + items.length + ')'}`);
console.log('\nNothing was sent. Items keep their status; the Boss still presses "Send approved queue".');
console.log('Verify: https://aigen.pctechguy.app/api/outreach  -> ready should be > 0');