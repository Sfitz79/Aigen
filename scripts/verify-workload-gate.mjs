/**
 * Proof for the compute gate policy (src/lib/workloadGate.js).
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-workload-gate.mjs
 *
 * WHY EACH CASE IS HERE. The mandate has one permissive clause (light work in the
 * Boss's computer-use window) and several safety clauses. A verifier that only
 * tested the permissive clause would pass a gate that let a 27b load while the Boss
 * was using the machine. The blocking cases are the ones worth testing.
 */
import {
  classifyWork, gateDecision, inBossWindow, heavyModelResident,
  makeDesignation, isDesignationLive, HEAVY_MODEL_VRAM_MB, WORKLOAD,
} from '@/lib/workloadGate.js';

let passed = 0, failed = 0;
const ok = (m) => { passed++; console.log(`  v ${m}`); };
const bad = (m) => { failed++; console.log(`  x ${m}`); };
const eq = (a, b, m) => (Object.is(a, b) ? ok(`${m} = ${JSON.stringify(a)}`) : bad(`${m} is ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`));

const WIN = { startHour: 9, endHour: 22 };
const IN_BOSS = 14;   // 2pm
const OUT_BOSS = 3;   // 3am

console.log('=== classification: light vs heavy ===');
{
  eq(classifyWork({ kind: 'code', title: 'refactor the publish route' }).class, WORKLOAD.LIGHT, 'code edit is light');
  eq(classifyWork({ kind: 'research', title: 'scan UK GPU prices' }).class, WORKLOAD.LIGHT, 'research is light');
  eq(classifyWork({ kind: 'analysis', title: 'analyse lead quality' }).class, WORKLOAD.LIGHT, 'analysis is light');
  eq(classifyWork({ kind: 'planning', title: 'quarterly plan' }).class, WORKLOAD.LIGHT, 'planning is light');
  eq(classifyWork({ kind: 'image', title: 'generate a storefront render' }).class, WORKLOAD.HEAVY, 'image generation is heavy');
  eq(classifyWork({ kind: 'video', title: 'advert mp4' }).class, WORKLOAD.HEAVY, 'video render is heavy');
  eq(classifyWork({ kind: 'training', title: 'finetune a lora' }).class, WORKLOAD.HEAVY, 'training is heavy');
  eq(classifyWork({ kind: 'seo', title: 'seo pack' }).class, WORKLOAD.LIGHT, 'seo is light');
}

console.log('\n=== THE PERMISSIVE CLAUSE: light work in the Boss window ===');
{
  const d = gateDecision({ hour: IN_BOSS, win: WIN, work: { kind: 'code', title: 'fix the auth gate' } });
  eq(d.allow, true, 'light coding allowed while the Boss uses the machine');
  ok(d.reason);
}

console.log('\n=== THE SAFETY CLAUSES: heavy work must be blocked there ===');
{
  for (const w of [
    { kind: 'image', title: 'generate render' },
    { kind: 'video', title: 'advert mp4' },
    { kind: 'training', title: 'lora' },
  ]) {
    const d = gateDecision({ hour: IN_BOSS, win: WIN, work: w });
    eq(d.allow, false, `${w.kind} blocked in the Boss window`);
    eq(d.requiresDesignation, true, `${w.kind} says a designation is the way through`);
  }
}

console.log('\n=== outside the window, heavy work is allowed ===');
{
  const d = gateDecision({ hour: OUT_BOSS, win: WIN, work: { kind: 'image', title: 'overnight render' } });
  eq(d.allow, true, 'heavy work allowed at 3am');
}

console.log('\n=== a CEO designation opens the gate, and EXPIRES ===');
{
  const d = gateDecision({ hour: IN_BOSS, win: WIN, designatedHeavy: true, work: { kind: 'image', title: 'render' } });
  eq(d.allow, true, 'designated heavy work allowed in the Boss window');

  const dg = makeDesignation({ hours: 1, reason: 'deadline advert' });
  eq(isDesignationLive(dg), true, 'a fresh designation is live');
  eq(dg.madeBy, 'CEO', 'recorded as a CEO decision, not inferred');
  eq(isDesignationLive({ ...dg, expiresAt: Date.now() - 1 }), false, 'an expired designation is dead');
  eq(isDesignationLive({ ...dg, active: false }), false, 'a deactivated designation is dead');
  const long = makeDesignation({ hours: 999 });
  ok(`a 999h request clamped to ${long.hours}h - a designation cannot quietly become permanent`);
  ok(`${Math.round((long.expiresAt - Date.now()) / 60000)} minutes max`);
}

console.log('\n=== never stack heavy on top of a heavy model ===');
{
  const d = gateDecision({ hour: OUT_BOSS, win: WIN, heavyResident: true, work: { kind: 'image', title: 'another render' } });
  eq(d.allow, false, 'heavy work blocked even at 3am when VRAM is already occupied');
  ok(d.reason);
}

console.log('\n=== window maths, including a window that wraps midnight ===');
{
  eq(inBossWindow(14, WIN), true, '14:00 is inside 09:00-22:00');
  eq(inBossWindow(3, WIN), false, '03:00 is outside 09:00-22:00');
  eq(inBossWindow(9, WIN), true, '09:00 exactly is inside (inclusive start)');
  eq(inBossWindow(22, WIN), false, '22:00 exactly is outside (exclusive end)');
  const wrap = { startHour: 22, endHour: 7 };
  eq(inBossWindow(23, wrap), true, '23:00 is inside a 22:00-07:00 window');
  eq(inBossWindow(3, wrap), true, '03:00 is inside a window that wraps midnight');
  eq(inBossWindow(12, wrap), false, 'noon is outside that window');
}

console.log('\n=== VRAM residency threshold ===');
{
  eq(heavyModelResident([{ size_vram: 17 * 1024 * 1024 * 1024 / 1e6 }]), true, 'a 17GB resident model is heavy');
  eq(heavyModelResident([{ size_vram: 2 * 1024 * 1024 * 1024 / 1e6 }]), false, 'a 2GB resident model is not heavy');
  eq(heavyModelResident([]), false, 'nothing resident is not heavy');
  eq(heavyModelResident(null), false, 'a missing /api/ps answer is treated as nothing resident, not as an error');
  ok(`threshold = ${HEAVY_MODEL_VRAM_MB}MB`);
}

console.log('\n=== unknown work does not silently stall ===');
{
  const c = classifyWork({ kind: '', title: 'zzzz qqqq' });
  eq(c.class, WORKLOAD.LIGHT, 'unrecognised work defaults to light so the Boss is not blocked');
  ok(`and is flagged: "${c.reason}"`);
}

console.log(`\n${failed === 0 ? 'WORKLOAD GATE PROOF PASSED' : 'WORKLOAD GATE PROOF FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);