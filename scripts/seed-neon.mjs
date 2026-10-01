#!/usr/bin/env node
/*
 * Seed durable state into Neon from the bundled read-only seeds.
 *
 * The bundled seeds (src/lib/org-seed.json, src/lib/boss-inbox-seed.json) are
 * what make the org chart and the marketing draft queue visible on a cold
 * instance. Seeding the DATABASE makes them durable in their own right, so the
 * app has real data even before any code path writes to it.
 *
 * IDEMPOTENT and non-destructive by default: an existing key is left alone
 * unless --force is passed. Seeding over live data would be a destructive write
 * from a single input, which is exactly the thing that must not happen by
 * accident.
 *
 * Usage:
 *   node scripts/seed-neon.mjs --url "postgres://..." [--force]
 */
const i = process.argv.indexOf('--url');
const url = (process.argv[i + 1] || process.env.DATABASE_URL || '').trim();
if (!url) { console.error('Pass --url "postgres://..."'); process.exit(2); }
const force = process.argv.includes('--force');

process.env.DATABASE_URL = url;
process.env.VERCEL = '1';

const { writeState, listKeys, storageDiagnostics } = await import('../src/lib/store.js');

const load = async (mod, fallback) => {
  try {
    const m = await import(mod, { with: { type: 'json' } });
    return m.default ?? m;
  } catch {
    return fallback;
  }
};

const SEEDS = [
  { key: 'org', mod: '../src/lib/org-seed.json', describe: 'org chart (departments + members)' },
  { key: 'boss-inbox', mod: '../src/lib/boss-inbox-seed.json', describe: 'marketing draft queue' },
];

console.log(JSON.stringify(await storageDiagnostics()));
const existing = await listKeys();
console.log(`existing keys in Neon: ${existing.length ? existing.join(', ') : 'none'}\n`);

let written = 0;
let skipped = 0;
for (const s of SEEDS) {
  const data = await load(s.mod, null);
  if (!data) { console.log(`  ${s.key}: seed file missing, skipped`); continue; }

  if (existing.includes(s.key) && !force) {
    console.log(`  ${s.key}: already in Neon, left alone (use --force to overwrite)`);
    skipped++;
    continue;
  }
  try {
    await writeState(s.key, data);
    const size = Array.isArray(data)
      ? `${data.length} entries`
      : `${data.members?.length ?? 0} members / ${data.departments?.length ?? 0} departments`;
    console.log(`  ${s.key}: seeded ${size}  (${s.describe})`);
    written++;
  } catch (err) {
    console.error(`  ${s.key}: FAILED - ${err?.message || err}`);
    process.exit(1);
  }
}

// Read back and report, so success is measured rather than assumed.
console.log('');
for (const s of SEEDS) {
  const { readState } = await import('../src/lib/store.js');
  const back = await readState(s.key);
  const ok = Array.isArray(back) ? back.length > 0 : !!back?.members?.length;
  console.log(`  verify ${s.key}: ${ok ? 'PRESENT' : 'MISSING'}`);
}

console.log(`\nwritten=${written} skipped=${skipped}`);
console.log('Set DATABASE_URL on the aigen Vercel project, redeploy, then:');
console.log('  GET  /api/health/storage   -> durable:true');
console.log('  POST /api/health/storage   -> ok:true');