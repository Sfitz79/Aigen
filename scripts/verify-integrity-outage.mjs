/**
 * The worker integrity gate must not confuse a JUDGE OUTAGE with a CONTENT REJECTION.
 *
 * WHY THIS TEST EXISTS
 * --------------------
 * Boss report 2026-10-13: 55 of 90 failed posts in campaign ops shared ONE cause, 51 of them
 * "Quality gate block: Worker integrity test failed (0/100)". Score 0 is only ever produced
 * by the judge returning nothing usable - a local Ollama call that was down, out of VRAM, or
 * truncated. It is NOT the judge scoring the copy 0.
 *
 * Because the two were indistinguishable, a transient box-level fault became 51 permanent
 * content rejections, and the ops view grouped a model outage together with real editorial
 * decisions. The business stopped posting and the reason was invisible.
 *
 * Fail-closed is CORRECT and is not what this test wants changed: an unverified post must not
 * be published. What must hold is that an outage is labelled an outage and retried, so it can
 * be re-run when the box is healthy - and so it is never counted against the copy.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-integrity-outage.mjs
 */
import { readFileSync } from 'node:fs';

let pass = 0;
let fail = 0;

function check(label, fn) {
  try {
    fn();
    pass += 1;
    console.log(`  PASS  ${label}`);
  } catch (e) {
    fail += 1;
    console.log(`  FAIL  ${label}`);
    console.log(`        ${e.message}`);
  }
}

const src = readFileSync(new URL('../src/lib/qualityGate.js', import.meta.url), 'utf8');

console.log('\nINTEGRITY GATE: an outage must not read as a content judgement\n');

check('the judge is retried before a post is blocked', () => {
  if (!/INTEGRITY_ATTEMPTS\s*=\s*3/.test(src)) throw new Error('no retry budget declared');
  if (!/attempt\s*<=\s*INTEGRITY_ATTEMPTS/.test(src)) throw new Error('retry loop is not bounded by the budget');
});

check('a thrown judge failure is reported as an OUTAGE, not a content rejection', () => {
  if (!/verdict:\s*'judge-unavailable'/.test(src)) throw new Error('no judge-unavailable verdict');
  if (!/retryable:\s*true/.test(src)) throw new Error('outage is not marked retryable');
  if (!/JUDGE OUTAGE, not a judgement on the copy/.test(src)) throw new Error('summary does not say it is an outage');
});

check('a genuine low score is still a content rejection and still blocks', () => {
  if (!/verdict:\s*'content-rejected'/.test(src)) throw new Error('no content-rejected verdict');
  if (!/Worker integrity test failed \(\$\{integrity\.score\}\/100\)/.test(src)) {
    throw new Error('the real score is no longer surfaced');
  }
  // Fail-closed must survive all of this: a non-passing integrity result never publishes.
  if (!/if\s*\(!integrity\.passed\)\s*\{[\s\S]{0,400}passed:\s*false/.test(src)) {
    throw new Error('a failed integrity check no longer forces passed:false');
  }
});

check('an unparseable judge reply is retried instead of recorded as a content rejection', () => {
  if (!/unusable:\s*true/.test(src)) throw new Error('unusable replies are not flagged');
  if (!/integrity\.unusable/.test(src)) throw new Error('the retry loop does not inspect the unusable flag');
});

check('the gate never publishes on a failed integrity result', () => {
  // Success is NOT a literal `passed: true` - it is computed as
  //   const passed = review.verdict === 'APPROVE' && review.score >= GENIE_PASS;
  // which is only reached AFTER the `if (!integrity.passed)` early return. Assert that
  // ordering directly, because that ordering IS the guarantee.
  const verdictIdx = src.indexOf('if (!integrity.passed)');
  const computeIdx = src.indexOf('const passed = review.verdict');

  if (verdictIdx === -1) throw new Error('no integrity early-return found');
  if (computeIdx === -1) throw new Error('no success computation found');
  if (computeIdx < verdictIdx) {
    throw new Error('success is computed BEFORE the integrity verdict - it could bypass the gate');
  }

  // And the early return must itself refuse.
  const tail = src.slice(verdictIdx, verdictIdx + 400);
  if (!/passed:\s*false/.test(tail)) {
    throw new Error('the integrity early-return does not force passed:false');
  }
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
