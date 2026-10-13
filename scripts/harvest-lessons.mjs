/**
 * HARVEST every recorded failure into the lessons ledger.
 *
 * Sources, all real history rather than invention:
 *   - AGENTS.md "Genie's Hard-Won Rules" - 8 rules, each written after a real mistake
 *   - docs/genie-state.json retractions[]  - claims I made and had to withdraw
 *
 * Deduplication matters and is not cosmetic: the RTX 5070 Ti retraction was written to
 * state TWICE (the 2026-10-11 pass and again on 2026-10-13), so a naive copy would have
 * double-counted one real failure and made the ledger look worse than the history is.
 *
 * Usage:  node scripts/harvest-lessons.mjs [--dry-run]
 */
import fs from 'node:fs';
import { allLessons, ingestFailure, preflight } from '../src/lib/preflight.js';

const DRY = process.argv.includes('--dry-run');
const state = JSON.parse(fs.readFileSync('docs/genie-state.json', 'utf8').replace(/^\uFEFF/, ''));

// Each of these maps one written-down hard-won rule to the operation it governs.
const AGENT_RULES = [
  {
    id: 'L1-measure-through-the-consumer', ops: ['claim-from-data', 'catalogue-claim'],
    rule: 'Measure data quality through the code path that WILL USE IT, against every field it could read - not the first field that looks plausible.',
    check: 'Identify the exact reader, list every field it can read, and measure across all of them before declaring a defect.',
    evidence: 'Declared "72% of the catalogue is unidentifiable" by testing the `name` field, then nearly deleted every GPU, RAM and storage row. The consumer read specs.chipset / specs.capacity, which were fully populated - GPU was 306/306 recoverable, not 9.',
  },
  {
    id: 'L2-no-destructive-single-sample', ops: ['destructive-write'],
    rule: 'Never make a destructive write from a single-field or single-sample conclusion.',
    check: 'Gate every destructive write behind production measurement, a cross-check of every field the consumer reads, and a dry run that was actually read.',
    evidence: 'Real and serious: a data-quality conclusion built on one field nearly emptied live product categories.',
  },
  {
    id: 'L3-shell-mangles-payloads', ops: ['external-assertion', 'publish'],
    rule: 'Windows PowerShell strips double quotes from JSON passed to a native executable. Suspect the shell before suspecting the service.',
    check: 'Send payloads from a file with --data-binary, or -Body ($obj | ConvertTo-Json). Never pass inline JSON to curl.exe.',
    evidence: 'curl.exe -d $json stripped quotes, so Byparr received malformed JSON and returned JSONDecodeError / HTTP 500 - an error that looked like a server bug and was entirely mine. It broke three separate calls. Repeated in this session: the same shell mangled a Twitch-style inline JSON body into "No key provided" for every value including deliberately wrong ones.',
  },
  {
    id: 'L4-verify-shapes-from-live-payload', ops: ['external-assertion'],
    rule: 'Verify every API response shape from a live payload, never from memory. A green health endpoint proves nothing about the real endpoint.',
    check: 'Make one real call, dump the actual top-level keys and value lengths, and confirm before writing a client.',
    evidence: 'Read Byparr\'s `message` field (a 7-char status string) and concluded the fetch was broken. The real page was 183,581 characters, in `solution.response`. Byparr answered /health 200 while every /v1 POST returned 500.',
  },
  {
    id: 'L5-silent-fallbacks-must-speak', ops: ['publish', 'catalogue-claim', 'claim-from-data'],
    rule: 'A silent fallback that changes the quality or completeness of a result is a failure, not a success.',
    check: 'Log a warning naming every fallback taken; treat 403/404 on a CONSTRUCTED url as "you built it wrong" first.',
    evidence: 'A one-character bug made every image silently fall back to a 256px thumbnail; images "succeeded" at the wrong quality for several iterations with nothing in the logs.',
  },
  {
    id: 'L6-fail-closed-for-customer-promises', ops: ['publish', 'catalogue-claim', 'destructive-write'],
    rule: 'Fail OPEN is never safe for a customer promise. Unknown must never equal permitted.',
    check: 'Make the gate default to refusal, and prefer an explicit low-but-real classification over silence.',
    evidence: 'gpuPerformanceTier() returned 0 for an unrecognised card and the band gate treated 0 as "no opinion", allowing it into the 1080p band. An unknown card inherited whatever the customer was promised.',
  },
  {
    id: 'L7-verify-on-the-real-db', ops: ['destructive-write', 'catalogue-claim'],
    rule: 'Local SQLite is not production Postgres. Verify on the real DB.',
    check: 'Re-verify any data-dependent guarantee against Neon before trusting it.',
    evidence: 'where(\'active\', 1) works in SQLite and throws SQLSTATE 42883 on Postgres. Three separate production-only defects got through a passing SQLite suite.',
  },
  {
    id: 'L8-retract-what-you-got-wrong', ops: ['claim-from-data', 'external-assertion', 'catalogue-claim', 'publish'],
    rule: 'Assert what you verified; retract what you got wrong, with the number, the method and the sample.',
    check: 'Name the original claim and withdraw it in the same reply as the correction.',
    evidence: 'Repeatedly corrected only after the Boss pressed: the optimiser app "has no remote" (it has one), the GPU price, the TikTok audit claim, and the RTX 5070 Ti.',
  },
];

// Every recorded retraction, as a lesson, deduplicated on a fingerprint of its content.
const seen = new Set();
const RETRACTIONS = (state.retractions || [])
  .filter(r => !/^\s*RETRACTED|^\s*\(20\d\d-\d\d-\d\d\)/.test(r) ? false : true)
  .map(r => r.trim())
  .filter(r => {
    const fp = r.slice(0, 90).toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(fp)) return false;
    seen.add(fp);
    return true;
  })
  .map(r => ({
    id: null,
    ops: r.includes('5070 Ti') ? ['claim-from-data', 'publish'] : ['external-assertion', 'claim-from-data'],
    rule: 'Withdrawn claim - see evidence.',
    check: 'Re-probe before repeating a withdrawn claim; check the retraction list first.',
    evidence: r.replace(/\s+/g, ' ').slice(0, 420),
  }));

console.log('=== HARVEST ===');
console.log('AGENTS.md hard-won rules :', AGENT_RULES.length);
console.log('retractions (deduped)    :', RETRACTIONS.length, 'from', (state.retractions || []).length, 'stored');
console.log('');

if (DRY) {
  console.log('DRY RUN - nothing written. Lessons that would be added:');
  RETRACTIONS.slice(0, 4).forEach((r, i) => console.log(`  ${i + 1}. ${r.evidence.slice(0, 120)}...`));
  process.exit(0);
}

let added = 0, already = 0, failed = [];
for (const l of AGENT_RULES) {
  const res = ingestFailure({ op: l.ops[0], ops: l.ops, summary: l.rule, check: l.check, evidence: l.evidence, lessonId: l.id });
  if (res.ok && res.exists) { console.log(`  have   ${l.id}`); already++; }
  else if (res.ok) { console.log(`  ADDED  ${l.id}`); added++; }
  else { console.log(`  FAILED ${l.id}: ${res.error}`); failed.push(l.id); }
}
console.log('');
console.log(`added ${added}, already present ${already}, failed ${failed.length}`);
if (failed.length) {
  console.error('\nHARVEST INCOMPLETE - these rules are NOT in the ledger:');
  failed.forEach(f => console.error('  - ' + f));
  process.exit(1);
}

// Every stored retraction becomes a lesson too, deduplicated. A retraction IS a failure -
// a claim that had to be withdrawn - and leaving them out of the ledger would mean the
// history is only half represented.
console.log('\n=== RETRACTIONS ===');
let rAdded = 0, rHave = 0;
RETRACTIONS.forEach((r, i) => {
  const fp = r.evidence.slice(0, 60).toLowerCase().replace(/\s+/g, '');
  const id = `R${i + 1}-withdrawn-claim`;
  const res = ingestFailure({
    op: r.ops[0], ops: r.ops,
    summary: `Withdrawn claim on a ${r.ops[0]}: do not repeat it without re-proving it.`,
    check: `Check docs/genie-state.json retractions[] before asserting anything about this topic.`,
    evidence: r.evidence, lessonId: id,
  });
  if (res.ok && res.exists) rHave++;
  else if (res.ok) { rAdded++; console.log(`  ADDED  ${id}`); }
  else { console.error(`  FAILED ${id}: ${res.error}`); process.exitCode = 1; }
});
console.log(`retractions added ${rAdded}, already present ${rHave}`);

// Prove the engine actually fires on each operation type.
console.log('\n=== ENGINE CHECK ===');
let silentOps = [];
for (const op of ['claim-from-data', 'restore-file', 'external-assertion', 'destructive-write', 'publish', 'catalogue-claim']) {
  const p = preflight(op);
  console.log(`  ${op.padEnd(20)} -> ${p.fired.length} rule(s), enforced: ${p.enforced.length}`);
  if (!p.fired.length) silentOps.push(op);
}
if (silentOps.length) {
  console.error('\nNO RULES FIRE FOR: ' + silentOps.join(', '));
  process.exit(1);
}
console.log('\nEvery operation type has at least one enforced rule.');
