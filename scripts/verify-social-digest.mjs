#!/usr/bin/env node
/**
 * Gate: automated social pipeline summarization (R&D finding 4e7013119c).
 * The digest must cite only stored interactions, say so when there are none,
 * and never call the LLM for an empty store.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  normaliseInteraction,
  buildDigestPrompt,
  emptyDigest,
  validateDigest,
  generateSocialDigest,
  readDigest,
  saveDigest,
} from '../src/lib/socialDigest.js';

let failures = 0;
const ok = (msg) => console.log(`  PASS  ${msg}`);
const bad = (msg) => { failures += 1; console.log(`  FAIL  ${msg}`); };
const eq = (a, b, label) => { if (String(a) === String(b)) ok(label); else bad(`${label}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

// --- normaliseInteraction ---------------------------------------------------
const n = normaliseInteraction({ platform: 'facebook', author: 'Alex', text: '  hello world  ', date: '2026-10-29' });
eq(n.platform, 'facebook', 'platform normalised');
eq(n.author, 'Alex', 'author normalised');
eq(n.text, 'hello world', 'text trimmed');
if (normaliseInteraction({ text: '' }) === null) ok('empty text -> null (nothing to summarise)');
else bad('empty text produced an interaction');
if (normaliseInteraction(null) === null) ok('null input -> null');
else bad('null input did not return null');

// --- empty store: LLM never called ----------------------------------------
let llmCalled = false;
const emptyResult = await generateSocialDigest({
  date: '2026-10-29',
  interactions: [],
  callLlm: async () => { llmCalled = true; return 'invented'; },
});
if (!llmCalled) ok('LLM is NOT called when there are no interactions');
else bad('LLM was called for an empty store - invention risk');
eq(emptyResult.digest.summary, 'No social interactions recorded today; nothing to summarise.', 'empty digest says so');
eq(emptyResult.digest.interactions, 0, 'empty digest records 0 interactions');
if (emptyResult.digest.source === 'empty') ok('empty digest is marked source=empty');
else bad('empty digest source is not "empty"');

// --- buildDigestPrompt includes only stored interactions --------------------
const interactions = [
  { platform: 'facebook', author: 'Sam', text: 'PC is slow', date: '2026-10-29' },
  { platform: 'x', author: 'Jo', text: 'price?', date: '2026-10-29' },
];
const prompt = buildDigestPrompt(interactions, '2026-10-29');
if (prompt.includes('Sam') && prompt.includes('PC is slow') && prompt.includes('Jo') && prompt.includes('price?')) {
  ok('the prompt contains every stored interaction');
} else bad('stored interactions missing from prompt');
if (prompt.includes('Cite ONLY the interactions listed')) ok('the prompt forbids invention');
else bad('the prompt does not forbid invention');
const emptyPrompt = buildDigestPrompt([], '2026-10-29');
if (emptyPrompt.includes('(none recorded)')) ok('empty prompt marks (none recorded)');
else bad('empty prompt did not mark (none recorded)');

// --- validateDigest ---------------------------------------------------------
const v1 = validateDigest('One. Two. Three.', interactions);
if (v1.ok && v1.summary === 'One. Two. Three.') ok('valid 3-sentence digest accepted');
else bad(`valid digest rejected: ${v1.reason}`);
const v2 = validateDigest('', interactions);
if (!v2.ok) ok('empty reply rejected');
else bad('empty reply accepted');
const v3 = validateDigest('a'.repeat(700), interactions);
if (!v3.ok) ok('over-long reply rejected');
else bad('over-long reply accepted');

// --- generateSocialDigest with LLM -----------------------------------------
let callCount = 0;
const res = await generateSocialDigest({
  date: '2026-10-29',
  interactions,
  callLlm: async (p) => { callCount += 1; return 'Urgent replies needed: Sam asked about a slow PC. Main objection: price. Recommended action: reply to both today.'; },
});
eq(callCount, 1, 'LLM called exactly once for a non-empty store');
if (res.ok && res.digest.interactions === 2) ok('digest records 2 interactions');
else bad(`digest failed: ${res.error}`);
if (res.digest.source === 'llm') ok('digest marked source=llm');
else bad('digest source is not "llm"');

// malformed LLM reply is rejected and nothing is stored as a new digest
const badRes = await generateSocialDigest({
  date: '2026-10-30',
  interactions,
  callLlm: async () => '   ',
});
if (!badRes.ok) ok('a malformed LLM reply is rejected');
else bad('a malformed LLM reply was accepted');

// --- structural wiring ------------------------------------------------------
const root = process.cwd();
const route = fs.readFileSync(path.join(root, 'src/app/api/social/digest/route.js'), 'utf8');
if (/generateSocialDigest/.test(route) && /readDigest/.test(route)) {
  ok('the route wires generate + read');
} else bad('the route does not wire the digest functions');
const panel = fs.readFileSync(path.join(root, 'src/components/studio/panels/SocialPanel.js'), 'utf8');
if (/\/api\/social\/digest/.test(panel)) {
  ok('SocialPanel calls the digest endpoint');
} else bad('SocialPanel does not call the digest endpoint');

console.log('');
if (failures === 0) { console.log('SOCIAL DIGEST PROOF PASSED'); process.exitCode = 0; }
else { console.log(`SOCIAL DIGEST PROOF FAILED — ${failures} problem(s)`); process.exitCode = 1; }
