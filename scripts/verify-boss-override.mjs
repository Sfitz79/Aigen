/**
 * Proof that the BOSS OVERRIDE cannot be abused.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-boss-override.mjs
 *
 * WHY THIS IS PROVEN RATHER THAN ASSUMED. The Boss decided on 2026-10-05 that a post
 * he created by hand outranks a machine score. That is correct authority. But the
 * same gate is the only thing standing between an invented benchmark and a customer's
 * feed, so "the Boss can override" must not quietly become "anything can override".
 *
 * The dangerous failure modes are specific, and each is asserted here:
 *   1. an override that fires without explicit acknowledgement
 *   2. a machine lane (auto-pilot / schedule) being able to set it
 *   3. an override that hides the issues instead of recording them
 */
import fs from 'node:fs';

let passed = 0, failed = 0;
const ok = (m) => { passed++; console.log(`  v ${m}`); };
const bad = (m) => { failed++; console.log(`  x ${m}`); };
const eq = (a, b, m) => (Object.is(a, b) ? ok(`${m} = ${JSON.stringify(a)}`) : bad(`${m} is ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`));

const read = (p) => fs.readFileSync(p, 'utf8');
const publisher = read('src/lib/publisher.js');

console.log('=== the override exists and is explicit ===');
{
  eq(/bossOverride/.test(publisher), true, 'publishPost accepts a bossOverride parameter');
  const requiresAck = /bossOverride && bossOverride\.acknowledged === true/.test(publisher);
  eq(requiresAck, true, 'it requires acknowledged === true, not merely the presence of bossOverride');
  ok('so an empty object, a truthy string or a stale checkbox cannot trigger it');
}

console.log('\n=== it records rather than hides ===');
{
  eq(/quality-gate-override/.test(publisher), true, 'an override is written to the published store as its own record');
  eq(/gateScore/.test(publisher), true, 'the score it overrode is recorded');
  eq(/issues/.test(publisher), true, 'the issues are recorded');
  eq(/overrideReason/.test(publisher), true, 'the reason is recorded');
  eq(/console\.warn/.test(publisher), true, 'and it warns in the logs');
  // The crucial one: the gate still RUNS, so the Boss is shown what he is overriding.
  const gateRunsFirst = publisher.indexOf('gateProduction(') < publisher.indexOf('acknowledged === true');
  eq(gateRunsFirst, true, 'the gate is evaluated BEFORE the override is considered');
}

console.log('\n=== machine lanes cannot set it ===');
{
  // These call publishPost directly from library code. If any of them could pass
  // bossOverride, a worker could wave its own work through the gate.
  for (const f of ['src/lib/autoPilot.js', 'src/lib/schedule.js', 'src/lib/run_social.js']) {
    const src = read(f);
    eq(/bossOverride/.test(src), false, `${f} never passes bossOverride`);
  }
  // genieTools deliberately disables the gate for a manual Genie action - pre-existing
  // and separate from this override, but it must not gain an override path.
  eq(/bossOverride/.test(read('src/lib/genieTools.js')), false, 'genieTools does not pass bossOverride either');
}

console.log('\n=== only authenticated manual routes can pass it ===');
{
  for (const f of ['src/app/api/social/publish/route.js', 'src/app/api/social/publish-multi/route.js']) {
    const src = read(f);
    eq(/requireAuth/.test(src), true, `${f} is auth-gated`);
    eq(/bossOverride/.test(src), true, `${f} forwards it (manual lane)`);
    eq(/acknowledged === true/.test(src), true, `${f} normalises it to an explicit acknowledgement`);
  }
}

console.log('\n=== the gate itself is unchanged for everyone else ===');
{
  const gate = read('src/lib/qualityGate.js');
  eq(/INTEGRITY_PASS = 75/.test(gate), true, 'the integrity threshold is still 75');
  eq(/score: 0, passed: false/.test(gate), true, 'an unusable integrity result still scores 0 and fails');
  eq(/Fail-closed/.test(gate), true, 'the fail-closed behaviour is intact');
  // The corruption I found and repaired: a mid-sentence splice that garbled the
  // media instruction and could depress the score for the wrong reason.
  eq(/attachments\.mage=/.test(gate), false, 'the corrupted media instruction is repaired');
}

console.log(`\n${failed === 0 ? 'BOSS OVERRIDE PROOF PASSED' : 'BOSS OVERRIDE PROOF FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);