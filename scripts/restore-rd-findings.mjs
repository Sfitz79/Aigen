#!/usr/bin/env node
/**
 * Recover the CEO decisions destroyed by the blind FIFO retention cap.
 *
 * WHAT HAPPENED (measured 2026-10-29). runRdScout merged findings with
 * `[...fresh, ...(st.findings || [])].slice(0, 150)`. Fresh suggestions arrive at
 * the head, so the TAIL - the oldest material, i.e. the findings already reviewed
 * and assigned - was dropped. Comparing the live store with the 22 Oct post-triage
 * backup: 108 findings had vanished, 79 of them decided.
 *
 * WHAT THIS RESTORES, and deliberately does NOT:
 *   - RESTORES the decided rows (approved / revise / implemented) from the last
 *     file that still holds the 2026-10-22 triage (the assignments and CEO
 *     guidance on those rows are real decisions and were lost).
 *   - RESTORES implemented records from the 10 Oct snapshot, because an audit
 *     trail of shipped work must not be reconstructable only from memory.
 *   - DOES NOT restore the PRE-triage approvals (rd-scout.json.pre-genie-triage-
 *     20261022T192150Z.bak). Those 90 approvals are the set the 2026-10-22 review
 *     rejected as duplicates / already-shipped / unverifiable. Re-injecting them
 *     would rebuild the noise the triage existed to clear.
 *   - DOES NOT touch suggested or rejected rows.
 *
 * Additive and idempotent: an id already in the store is never overwritten, so a
 * newer decision always beats the archived copy.
 */
import fs from 'node:fs';
import { primeScout, restoreFindings, readRdScout } from '../src/lib/rdScout.js';

const CUR = '/app/.local/rd-scout.json';
const SOURCES = [
  {
    file: '/app/.local/rd-scout.json.before-social-pipeline-implemented.json',
    statuses: ['approved', 'revise', 'implemented'],
    why: '2026-10-22 post-triage decisions (assignments + CEO guidance)',
  },
  {
    file: '/app/.local/backups/rd-scout-20261010T195750Z.json',
    statuses: ['implemented'],
    why: 'implemented records for the audit trail',
  },
];

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    console.log(`  SKIP  ${file} (${err.code || err.message})`);
    return null;
  }
};

const current = readJson(CUR);
const currentIds = new Set((current?.findings || []).map((f) => String(f.id)));
console.log(`Live store: ${currentIds.size} finding(s)`);

const now = new Date().toISOString();
const wanted = new Map();
for (const src of SOURCES) {
  const parsed = readJson(src.file);
  const rows = Array.isArray(parsed?.findings) ? parsed.findings : [];
  const take = rows.filter((f) => f?.id && src.statuses.includes(String(f.status)));
  const missing = take.filter((f) => !currentIds.has(String(f.id)));
  console.log(`${src.file.split('/').pop()}: ${rows.length} row(s), ${take.length} in scope, ${missing.length} missing from the live store  <- ${src.why}`);
  for (const f of missing) {
    if (wanted.has(String(f.id))) continue;
    wanted.set(String(f.id), {
      ...f,
      restoredAt: now,
      restoredFrom: src.file.split('/').pop(),
      restoreNote:
        'Restored 2026-10-29: evicted in error by the blind FIFO retention cap (the oldest, i.e. already-reviewed, findings were dropped). Status and CEO guidance are the ones recorded on 2026-10-22.',
    });
  }
}

const incoming = [...wanted.values()];
console.log(`Recovering ${incoming.length} decided finding(s)`);
for (const f of incoming) console.log(`  + ${f.id} ${String(f.status).padEnd(11)} ${f.effort || '?'} ${(f.product || '-').padEnd(9)} ${f.title}`);

await primeScout();
const before = (readRdScout().findings || []).length;
const result = await restoreFindings(incoming);
const after = (readRdScout().findings || []).length;

console.log(JSON.stringify({ before, after, ...result }, null, 2));
const ok = result.ok && after >= before && result.restored === incoming.length;
console.log(ok ? 'RD RECOVERY PASSED' : 'RD RECOVERY FAILED');
process.exitCode = ok ? 0 : 1;
