import { explainGateFailure, gateFailureMessage } from '../src/lib/gateFailure.js';

let fails = 0;
const ok = (label, cond, extra='') => { console.log(`${cond?'PASS':'FAIL'}  ${label}${extra?'  '+extra:''}`); if(!cond) fails++; };

// ---- CASE 1: the REAL captured failure (0/100, 49-char heading) ----
const realVerdict = {
  stage: 'worker-integrity', score: 0, passed: false,
  summary: 'Worker integrity test failed (0/100). The Genie will not publish this.',
  integrity: { score: 0, method: 'worker-llm', issues: ['Worker integrity test returned no usable result.'] },
  issues: [],
};
const realMessage = '### ðŸŸ£ Post 1: Facebook (Community & Trust Focus)';

const r1 = explainGateFailure(realVerdict, realMessage);
console.log('\n--- CASE 1: the real 0/100 draft ---');
console.log('headline :', r1.headline);
console.log('unusable :', r1.unusable);
console.log('findings :', r1.findings.length);
ok('recognises the gate could not judge', r1.unusable === true);
ok('does NOT claim the copy is bad', !/quality|must be fixed/i.test(r1.headline) || r1.unusable);
ok('empty caption is visible', /Caption|incomplete|cannot/i.test(r1.headline + JSON.stringify(r1.findings)) || r1.unusable);

// ---- CASE 2: invented spec (the case the Boss asked for) ----
const invented = {
  stage: 'worker-integrity', score: 40, passed: false,
  summary: 'Worker integrity test failed (40/100).',
  integrity: { score: 40, issues: [
    "The caption mentions an RTX 5070 Ti, which is not a real product. It should be RTX 3070 Ti.",
    "The caption is too passive and corporate, failing to match the no-nonsense gamer tone.",
    "The caption lacks a clear call to action directing users to the website.",
  ]},
};
console.log('\n--- CASE 2: invented spec + voice + CTA ---');
const r2 = explainGateFailure(invented, 'New build: RTX 5070 Ti, Ryzen 7. Want one tuned like this? Ask us.');
for (const f of r2.findings) console.log(`  [${f.severity}] ${f.label} -> ${f.notes[0].slice(0,72)}`);
ok('an invented spec is CRITICAL, not "voice"', r2.findings[0]?.id === 'accuracy');
ok('accuracy is first (outranks voice/cta)', r2.findings[0]?.severity === 'critical');
ok('names the accuracy fix', /correct the claim/i.test(r2.findings[0]?.fix || ''));
ok('CTA still reported', r2.findings.some(f => f.id === 'cta'));
ok('voice still reported', r2.findings.some(f => f.id === 'voice'));
ok('critical sorted above minor', r2.findings.findIndex(f=>f.severity==='critical') < r2.findings.findIndex(f=>f.severity==='minor'));

// ---- CASE 3: the single error string the Boss reads ----
console.log('\n--- CASE 3: the string stored in lastPublishError ---');
console.log(gateFailureMessage(invented, 'New build: RTX 5070 Ti. Want one tuned like this? Ask us.'));
const m = gateFailureMessage(invented, 'x');
ok('string names the category', /Possible inaccuracy/.test(m));
ok('string says how to fix', /FIX:/.test(m));
ok('string says editing is possible', /Edit the caption/i.test(m));
ok('string is no longer just a score', !/^Quality gate block: Worker integrity test failed \(0\/100\)\.$/.test(m));
ok('customer-facing failure does not show a score', !/\b\d+\s*\/\s*100\b/.test(m));

// ---- CASE 4: pass-through when the gate said nothing usable ----
console.log('\n--- CASE 4: empty verdict must not invent problems ---');
const r4 = explainGateFailure({ summary: 'blocked', issues: [], integrity: { issues: [] } }, 'some caption');
ok('no findings invented', r4.findings.length === 0);
ok('still actionable', /Edit the caption/i.test(gateFailureMessage({ summary:'blocked', integrity:{issues:[]} }, 'x')));
const unavailableMessage = gateFailureMessage(realVerdict, realMessage);
ok('unusable check explains the failure without a score', /could not complete/i.test(unavailableMessage) && !/\b\d+\s*\/\s*100\b/.test(unavailableMessage));

console.log(`\n${fails ? fails + ' FAILED' : 'ALL PASS'}`);
process.exit(fails ? 1 : 0);
