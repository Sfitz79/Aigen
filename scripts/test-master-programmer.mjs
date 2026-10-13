// Tests the master programmer + preflight ledger. Mutation-proven: each guard is shown
// to FAIL when the thing it guards is broken, because a guard that cannot fail is the
// same fake-green defect this whole system was built to stop.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let fails = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) fails++; };

// Run the modules from a SANDBOX cwd so the real ledger is never mutated by a test.
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-test-'));
fs.mkdirSync(path.join(sandbox, 'docs'), { recursive: true });
fs.writeFileSync(path.join(sandbox, 'docs', 'lessons.json'), fs.readFileSync('docs/lessons.json', 'utf8'));
process.chdir(sandbox);

const { preflight, ingestFailure, allLessons, lessonIntegrity, OPS } = await import('../src/lib/preflight.js');
const { recordClaim, integrityCheck, layoutCheck, MIN_SAMPLE } = await import('../src/lib/masterProgrammer.js');

console.log('=== LEDGER ===');
const lessons = allLessons();
ok('ledger is populated', lessons.length >= 8, `${lessons.length} lessons`);
ok('lesson integrity clean', lessonIntegrity().length === 0, lessonIntegrity().join('; ') || 'no problems');
const noEvidence = lessons.filter(l => (l.instances || 0) > 0 && !l.evidence);
ok('every lesson with an instance has evidence', noEvidence.length === 0, noEvidence.map(l => l.id).join(','));

// --- every operation type must fire at least one ENFORCED rule ---
console.log('\n=== COVERAGE ===');
for (const op of OPS) {
  const p = preflight(op);
  ok(`${op} fires >=1 enforced rule`, p.enforced.length > 0, `fired=${p.fired.length} enforced=${p.enforced.length}`);
}

// --- fail closed on an unknown operation type ---
console.log('\n=== FAIL-CLOSED ===');
const bad = preflight('not-a-real-op');
ok('unknown op is rejected', bad.ok === false);

// --- the claim gate ---
console.log('\n=== CLAIM GATE ===');
ok('a claim with no source is refused', recordClaim({ op: 'claim-from-data', claim: 'prices are fine', sampleSize: 0 }).certifiable === false);
ok('a 1-sample claim is refused (L1)', recordClaim({ op: 'claim-from-data', claim: 'one GPU', source: 'gpu.json', sampleSize: 1 }).certifiable === false);
const atMin = recordClaim({ op: 'claim-from-data', claim: 'three GPUs', source: 'gpu.json', sampleSize: MIN_SAMPLE });
ok('a claim at the minimum sample is CERTIFIABLE', atMin.certifiable === true, atMin.problems.join('; ') || 'no problems');
ok('a certifiable claim is NOT yet certified (pending)', atMin.certified === false);
ok('re-sending it as verified RECORDS it',
   recordClaim({ op: 'claim-from-data', claim: 'three GPUs', source: 'gpu.json', sampleSize: MIN_SAMPLE, verdict: 'verified' }).certified === true);
ok('an empty claim text is refused', recordClaim({ op: 'claim-from-data', claim: '   ', source: 'x', sampleSize: 10 }).certifiable === false);
ok('a claim with NO sample size is refused', recordClaim({ op: 'claim-from-data', claim: 'x', source: 'y' }).certifiable === false);

// --- the layout gate: the mistake that actually happened ---
console.log('\n=== LAYOUT GATE (the master-update.js mistake) ===');
const exists = path.join(sandbox, 'present.txt');
fs.writeFileSync(exists, 'x');
ok('an existing path passes', layoutCheck({ entry: 'f.js', resolvedPaths: [exists] }).ok === true);
const missing = path.join(sandbox, 'src', 'data', 'things.csv');
const badLayout = layoutCheck({ entry: 'master-update.js', resolvedPaths: [exists, missing] });
ok('a missing target path is REFUSED', badLayout.ok === false);
ok('the refusal names the missing path', badLayout.summary.includes('src'));
// even though the artefact itself parses perfectly - syntax proves nothing
const artefact = path.join(sandbox, 'artefact.js');
fs.writeFileSync(artefact, 'import x from "./nope.mjs";');
ok('a syntactically fine artefact is still refused on layout', layoutCheck({ entry: 'artefact.js', resolvedPaths: [missing] }).ok === false);

// --- the full integrity check ---
console.log('\n=== INTEGRITY CHECK ===');
ok('clean run passes', integrityCheck({ changedFiles: ['README.md'] }).ok === true);
ok('an uncertified claim fails the check', integrityCheck({ claims: [{ claim: 'unsourced', verdict: 'pending' }] }).ok === false);
ok('a withdrawn claim is allowed', integrityCheck({ claims: [{ claim: 'was wrong', verdict: 'withdrawn' }] }).ok === true);
ok('a bad restore fails the check', integrityCheck({ restores: [{ entry: 'old.js', resolvedPaths: [missing] }] }).ok === false);

// --- MUTATION: break a lesson's check, the gate must notice ---
console.log('\n=== MUTATION (guards must be able to fail) ===');
const raw = JSON.parse(fs.readFileSync(path.join(sandbox, 'docs', 'lessons.json'), 'utf8'));
const target = raw.lessons.find(l => (l.instances || 0) > 0);
const saved = target.check;
target.check = '';
fs.writeFileSync(path.join(sandbox, 'docs', 'lessons.json'), JSON.stringify(raw));
ok('an emptied lesson check is detected', integrityCheck({}).problems.some(p => p.includes(target.id)));
target.check = saved;
fs.writeFileSync(path.join(sandbox, 'docs', 'lessons.json'), JSON.stringify(raw));
ok('restoring the check clears the problem', integrityCheck({}).problems.every(p => !p.includes(target.id)));

// --- the ledger grows: prove ingest actually changes something ---
console.log('\n=== LEDGER GROWS ===');
const before = allLessons().find(l => l.id === 'L8-retract-what-you-got-wrong').instances;
ingestFailure({ op: 'publish', lessonId: 'L8-retract-what-you-got-wrong', evidence: 'test instance' });
const after = allLessons().find(l => l.id === 'L8-retract-what-you-got-wrong').instances;
ok('ingesting a real failure increments its lesson', after === before + 1, `${before} -> ${after}`);
const fresh = ingestFailure({ op: 'publish', summary: 'a brand new lesson', evidence: 'x' });
ok('a new lesson can be added', fresh.ok === true && allLessons().length === lessons.length + 1);

console.log(`\n${fails ? `${fails} FAILED` : 'ALL PASS'}`);
process.exit(fails ? 1 : 0);
