#!/usr/bin/env node
/**
 * Gate: automated insight generation (Text-to-Action) (R&D finding cbdccd4110).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  normaliseLead,
  buildInsightPrompt,
  emptyInsight,
  validateInsight,
  generateLeadInsight,
  readInsight,
  saveInsight,
} from '../src/lib/leadInsights.js';

let failures = 0;
const ok = (msg) => console.log('  PASS  ' + msg);
const bad = (msg) => { failures += 1; console.log('  FAIL  ' + msg); };
const eq = (a, b, label) => { if (String(a) === String(b)) ok(label); else bad(label + ': expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); };

// normaliseLead
const n = normaliseLead({ leadName: 'Alex', status: 'new', score: 70, budget: 1200, platform: 'facebook', groupName: 'UK PC', messageSnippet: '  wants 1440p  ', date: '2026-10-31' });
eq(n.name, 'Alex', 'name normalised');
eq(n.status, 'new', 'status normalised');
eq(n.score, 70, 'score normalised');
eq(n.message, 'wants 1440p', 'message trimmed');
if (normaliseLead({}) === null) ok('empty lead -> null');
else bad('empty lead did not return null');
if (normaliseLead(null) === null) ok('null input -> null');
else bad('null input did not return null');

// empty store: LLM never called
let llmCalled = false;
const emptyResult = await generateLeadInsight({
  date: '2026-10-31',
  leads: [],
  callLlm: async () => { llmCalled = true; return 'invented'; },
});
if (!llmCalled) ok('LLM is NOT called when there are no leads');
else bad('LLM was called for an empty store - invention risk');
eq(emptyResult.insight.summary, 'No leads captured yet; nothing to analyse.', 'empty insight says so');
eq(emptyResult.insight.leads, 0, 'empty insight records 0 leads');
if (emptyResult.insight.source === 'empty') ok('empty insight marked source=empty');
else bad('empty insight source is not "empty"');

// prompt includes only stored leads
const leads = [
  { leadName: 'Sam', status: 'new', score: 80, budget: 1500, platform: 'facebook', groupName: 'UK Gamers', messageSnippet: 'wants 1440p', date: '2026-10-31' },
  { leadName: 'Jo', status: 'contacted', score: 40, budget: 900, platform: 'x', groupName: 'PC Build', messageSnippet: 'price?', date: '2026-10-31' },
];
const prompt = buildInsightPrompt(leads, '2026-10-31');
if (prompt.includes('Sam') && prompt.includes('wants 1440p') && prompt.includes('Jo') && prompt.includes('price?')) ok('prompt contains every stored lead');
else bad('stored leads missing from prompt');
if (prompt.includes('Cite ONLY the leads listed')) ok('prompt forbids invention');
else bad('prompt does not forbid invention');
const emptyPrompt = buildInsightPrompt([], '2026-10-31');
if (emptyPrompt.includes('(none captured)')) ok('empty prompt marks (none captured)');
else bad('empty prompt did not mark (none captured)');

// validateInsight
const v1 = validateInsight('One. Two. Three.', leads);
if (v1.ok && v1.summary === 'One. Two. Three.') ok('valid 3-sentence insight accepted');
else bad('valid insight rejected: ' + v1.reason);
const v2 = validateInsight('', leads);
if (!v2.ok) ok('empty reply rejected');
else bad('empty reply accepted');
const v3 = validateInsight('a'.repeat(700), leads);
if (!v3.ok) ok('over-long reply rejected');
else bad('over-long reply accepted');

// generate with LLM
let callCount = 0;
const res = await generateLeadInsight({
  date: '2026-10-31',
  leads,
  callLlm: async (p) => { callCount += 1; return 'Hot leads: Sam (score 80, wants 1440p). Main objection: price from Jo. Recommended action: reply to both today.'; },
});
eq(callCount, 1, 'LLM called exactly once for a non-empty store');
if (res.ok && res.insight.leads === 2) ok('insight records 2 leads');
else bad('insight failed: ' + res.error);
if (res.insight.source === 'llm') ok('insight marked source=llm');
else bad('insight source is not "llm"');

const badRes = await generateLeadInsight({
  date: '2026-11-01',
  leads,
  callLlm: async () => '   ',
});
if (!badRes.ok) ok('a malformed LLM reply is rejected');
else bad('a malformed LLM reply was accepted');

// structural wiring
const root = process.cwd();
const route = fs.readFileSync(path.join(root, 'src/app/api/leads/insights/route.js'), 'utf8');
if (/generateLeadInsight/.test(route) && /readInsight/.test(route)) ok('route wires generate + read');
else bad('route does not wire the insight functions');
const panel = fs.readFileSync(path.join(root, 'src/components/studio/panels/CRMPanel.js'), 'utf8');
if (/\/api\/leads\/insights/.test(panel)) ok('CRMPanel calls the insights endpoint');
else bad('CRMPanel does not call the insights endpoint');

console.log('');
if (failures === 0) { console.log('LEAD INSIGHTS PROOF PASSED'); process.exitCode = 0; }
else { console.log('LEAD INSIGHTS PROOF FAILED - ' + failures + ' problem(s)'); process.exitCode = 1; }
