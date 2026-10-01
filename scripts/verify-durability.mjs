#!/usr/bin/env node
/*
 * Prove the durable store against the REAL database, not a mock.
 *
 * The whole point of this work is that "it saved" used to be a claim nobody
 * could check. So this test does the only thing that counts:
 *
 *   1. write a value to Neon
 *   2. throw the in-memory cache away (simulating what a cold start does)
 *   3. read it back through a completely fresh code path
 *   4. confirm the value survived
 *
 * A cache would pass step 1 and fail step 4. That is the whole distinction.
 *
 * Usage: node scripts/verify-durability.mjs --url "postgres://..."
 */
const argUrl = (() => {
  const i = process.argv.indexOf('--url');
  return i !== -1 ? process.argv[i + 1] : '';
})();
const url = (argUrl || process.env.DATABASE_URL || '').trim();
if (!url) {
  console.error('Pass --url "postgres://..." or set DATABASE_URL.');
  process.exit(2);
}

process.env.DATABASE_URL = url;
process.env.VERCEL = '1'; // force the durable path, exactly as production does

const { makeDurable } = await import('../src/lib/durable.js');
const { storageDiagnostics } = await import('../src/lib/store.js');

const key = `verify__${Date.now()}`;
let localWriteCount = 0;

console.log('1. storage diagnostics');
console.log('  ', JSON.stringify(await storageDiagnostics()));

console.log('\n2. write through the durable adapter (local writer counted)');
const d = makeDurable({
  key,
  readLocal: () => null,
  writeLocal: () => { localWriteCount++; },
});
const payload = { marker: 'survives-a-cold-start', n: 1 };
d.write(payload);
console.log('   queued; flushing...');
const flushed = await d.flush();
console.log('   flush:', JSON.stringify(flushed));
console.log('   local file writes:', localWriteCount, '(expected 1 - preserved behaviour)');

console.log('\n3. simulate a cold start: throw the cache away');
d.reset();
console.log('   cache reset');

console.log('\n4. read back through a BRAND NEW adapter (fresh cache, no local fallback)');
const fresh = makeDurable({
  key,
  readLocal: () => { throw new Error('local fallback must NOT be needed'); },
  writeLocal: () => {},
});
const back = await fresh.prime();

const ok = back && back.marker === payload.marker;
console.log('   read back:', JSON.stringify(back));
console.log(`\nRESULT: ${ok ? 'DURABLE - the value survived with no local file and no cache' : 'NOT DURABLE'}`);

console.log('\n5. clean up');
const { writeState, deleteState } = await import('../src/lib/store.js');
void writeState;
// Actually delete, not write null. Writing null left the row in place holding
// JSON null, so a run that printed "cleaned up" had not cleaned up.
await deleteState(key);
const { neon } = await import('@neondatabase/serverless');
const sql = neon(url);
const left = await sql`SELECT count(*)::int n FROM app_state WHERE key LIKE 'verify__%' OR key LIKE '__storage_probe__%'`;
const allKeys = await sql`SELECT key FROM app_state ORDER BY key`;
console.log(`   leftover probe rows: ${left[0].n} (expected 0)`);
console.log(`   keys remaining in app_state: ${allKeys.length ? allKeys.map((r) => r.key).join(', ') : 'none'}`);

process.exit(ok && left[0].n === 0 ? 0 : 1);