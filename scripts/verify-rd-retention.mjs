#!/usr/bin/env node
/**
 * Gate: the R&D findings store must never silently delete a CEO decision.
 *
 * Measured defect (2026-10-29). runRdScout merged with
 *   const merged = [...fresh, ...(st.findings || [])].slice(0, MAX_FINDINGS)
 * a blind FIFO cap. New suggestions arrive at the head, so the OLDEST material
 * was dropped - and the oldest material is the reviewed material. Against the
 * 22 Oct post-triage backup, 108 findings had vanished from the live store and
 * 79 of them were decided (approved / revise / implemented). The Boss's standing
 * instruction is to implement the approved findings; a store that deletes them
 * makes that impossible and destroys the sign-off audit trail.
 *
 * This runs the REAL exported retainFindings() from src/lib/rdScout.js, and
 * includes a negative control so the test cannot pass vacuously: it asserts that
 * the old FIFO rule WOULD have dropped decided findings in the same fixture.
 */
import { retainFindings, isDecidedFinding } from '../src/lib/rdScout.js';

let failures = 0;
const ok = (msg) => console.log(`  PASS  ${msg}`);
const bad = (msg) => {
  failures += 1;
  console.log(`  FAIL  ${msg}`);
};

const CAP = 150;
// Index 0 is the NEWEST row, because the store is newest-first. Age decreases
// with index, so the tail is the oldest material - which is exactly where the
// reviewed findings end up after a few weeks of scanning.
const mk = (i, status, extra = {}) => ({
  id: `f${String(i).padStart(4, '0')}`,
  title: `Finding ${i}`,
  status,
  at: new Date(Date.UTC(2026, 8, 1) + (2000 - i) * 60000).toISOString(),
  ...extra,
});

// The real shape, measured: a head of fresh undecided suggestions, a middle of
// already-decided rows, and the EARLIEST reviewed material sitting at the tail.
const fixture = [
  ...Array.from({ length: 60 }, (_, i) => mk(i, 'suggested')),
  ...Array.from({ length: 90 }, (_, i) => mk(60 + i, i % 2 ? 'rejected' : 'suggested')),
  ...Array.from({ length: 50 }, (_, i) => mk(150 + i, i % 20 === 0 ? 'implemented' : i % 7 === 0 ? 'revise' : 'approved', { ceoSignedOffAt: '2026-10-22T00:00:00.000Z' })),
];
const decidedIds = fixture.filter(isDecidedFinding).map((f) => f.id);

// Negative control: prove the OLD rule loses data on this very fixture.
const oldWay = fixture.slice(0, CAP);
const oldLoss = decidedIds.filter((id) => !oldWay.some((f) => f.id === id));
if (oldLoss.length > 0) ok(`negative control: the old FIFO cap would have dropped ${oldLoss.length} decided finding(s)`);
else bad('negative control failed - the old FIFO rule would not have lost anything, so this fixture proves nothing');

const { findings, evicted, overCap } = retainFindings(fixture, CAP);

const lostDecided = decidedIds.filter((id) => !findings.some((f) => f.id === id));
if (!lostDecided.length) ok(`all ${decidedIds.length} decided findings survived retention`);
else bad(`retention deleted ${lostDecided.length} decided finding(s): ${lostDecided.slice(0, 5).join(', ')}`);

const evictedDecided = evicted.filter(isDecidedFinding);
if (!evictedDecided.length) ok('nothing decided was even queued for eviction');
else bad(`${evictedDecided.length} decided finding(s) were queued for eviction`);

if (findings.length <= fixture.length) ok(`retention did shed rows (${fixture.length} -> ${findings.length})`);
else bad('retention grew the list');

if (evicted.length === 50) ok(`evicted exactly the 50 undecided rows needed to reach the ${CAP} cap`);
else bad(`expected 50 evictions to reach the cap, got ${evicted.length} (total ${findings.length})`);

const evictedByAge = evicted.every((f, i) => i === 0 || new Date(evicted[i - 1].at) <= new Date(f.at));
if (evictedByAge) ok('eviction is oldest-first, so recent undecided work is kept');
else bad('eviction is not oldest-first');

// Above the cap with decided material alone: nothing may be evicted, and the
// overflow must be REPORTED rather than hidden.
const heavy = Array.from({ length: CAP + 12 }, (_, i) => mk(i, 'approved', { ceoSignedOffAt: '2026-10-22T00:00:00.000Z' }));
const heavyResult = retainFindings(heavy, CAP);
if (heavyResult.findings.length === heavy.length && !heavyResult.evicted.length) {
  ok(`decided-only overflow is held (${heavy.length} kept) instead of deleting a decision`);
} else {
  bad('decided-only overflow evicted rows');
}
if (heavyResult.overCap === 12) ok('the overflow above the cap is reported as overCap=12');
else bad(`overCap should be 12, got ${heavyResult.overCap}`);

// A finding with a sign-off stamp but a drifted status still counts as decided.
if (isDecidedFinding({ status: 'suggested', ceoSignedOffAt: '2026-10-22T00:00:00.000Z' })) {
  ok('a ceoSignedOffAt stamp protects a finding even if its status drifted');
} else {
  bad('a signed-off finding with a drifted status would be evictable');
}

console.log('');
if (failures === 0) {
  console.log('RD RETENTION PROOF PASSED');
  process.exitCode = 0;
} else {
  console.log(`RD RETENTION PROOF FAILED — ${failures} problem(s)`);
  process.exitCode = 1;
}
