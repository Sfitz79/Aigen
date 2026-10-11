/**
 * DIAGNOSTIC ONLY - reproduces the worker integrity judge's LLM call and dumps
 * the RAW model output plus the parsed verdict.
 *
 * WHY THIS EXISTS (2026-10-11): the Owner Portal publish returned
 *   "Quality gate block: Worker integrity test failed (0/100)."
 * A real 0/100 from the worker is possible but suspicious: every historical
 * block in schedule.json scored 60-85. A literal 0 is what
 * qualityGate.js:213-215 returns when the model output could not be parsed:
 *   { score: 0, passed: false, issues: ['Worker integrity test returned no usable result.'] }
 * So the two possibilities are (a) the model genuinely scored 0, or (b) the
 * model returned something unparseable. The gate hides that difference behind
 * the same message, so this script prints both the raw text and the verdict.
 *
 * Usage (inside the container or repo root):
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/repro-gate-json.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { generateText, llmProviderInfo } from '../src/lib/llm.js';

const SCHEDULES = [
  '.local/schedule.json',
  'public/schedule/schedule.json',
];

function loadLatest() {
  for (const rel of SCHEDULES) {
    const abs = path.join(process.cwd(), rel);
    if (!fs.existsSync(abs)) continue;
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
    const items = Array.isArray(parsed) ? parsed : (parsed.items || parsed.schedule || []);
    const blocked = items
      .filter((i) => /Quality gate block/.test(String(i.error || '')))
      .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
    if (blocked.length) return { source: rel, item: blocked[0] };
  }
  return null;
}

const found = loadLatest();
const item = found?.item;

const caption = item?.message
  || 'Is a £999 all-in gaming PC actually a good deal in 2026? Here is what to check before you buy one.';
const imageUrl = item?.imageUrl || '/uploads/1791553173043-Designer__3_.jpeg';
const platforms = item?.platforms?.map?.((p) => (typeof p === 'string' ? p : p.id)) || ['facebook-page', 'instagram'];
const topic = item?.specs?.topic || item?.topic || 'gaming PC deal';

const info = llmProviderInfo();
console.log('--- provider');
console.log('  primary:', info.provider, '(', info.label, ') model=', info.model);
console.log('  fallbacks:', info.alternates.map((a) => `${a.id}:${a.available ? 'AVAILABLE' : a.reason}`).join(', ') || '(none)');
console.log('--- draft');
console.log('  source :', found?.source || '(none - using synthetic caption)');
console.log('  id     :', item?.id);
console.log('  error  :', String(item?.error || '').slice(0, 120));
console.log('  image  :', imageUrl);
console.log('  caption chars:', String(caption).length);

const { productionContextForBudget, verifiedMarketFacts } = await import('../src/lib/qualityGate.js')
  .then((m) => ({ productionContextForBudget: m.productionContextForBudget, verifiedMarketFacts: m.verifiedMarketFacts }))
  .catch(() => ({ productionContextForBudget: () => '', verifiedMarketFacts: () => '' }));

const system = `${productionContextForBudget()}
${verifiedMarketFacts()}

You are the PCTechGuy WORKER AGENT tasked with an INTEGRITY TEST on a draft social production BEFORE it can be published.

Respond ONLY as JSON:
{ "score": <0-100>, "passed": <true/false>, "accuracy": {"status":"ok","detail":""}, "brand": {"status":"ok","detail":""}, "professional": {"status":"ok","detail":""}, "media": {"status":"ok","detail":""}, "issues": [], "fixes": [] }`;

const prompt = `INTEGRITY TEST - DRAFT PRODUCTION TO VALIDATE:

Platforms: ${platforms.join(', ')}
Caption:"""
${String(caption).slice(0, 2500)}
"""
Media: image=${imageUrl} video=(none)

Check hard: no invented prices/specs, brand voice, studio-grade, media present, no placeholder text.`;

const t0 = Date.now();
let raw;
try {
  raw = await generateText({ system, prompt, json: true, temperature: 0.2, maxTokens: 900, task: 'json' });
} catch (e) {
  console.log('--- generateText THREW:', e?.message || e);
  process.exit(1);
}
const ms = Date.now() - t0;

console.log(`--- raw model output (${ms}ms, ${raw ? raw.length : 0} chars)`);
console.log(raw === undefined || raw === null ? '(undefined)' : JSON.stringify(String(raw)));
console.log('--- raw length:', raw == null ? 'null/undefined' : String(raw).length);

let parsed = null;
try {
  parsed = JSON.parse(String(raw));
} catch {
  const m = String(raw).match(/\{[\s\S]*\}/);
  if (m) {
    try { parsed = JSON.parse(m[0]); console.log('--- recovered via brace-extract'); } catch (e2) { console.log('--- brace-extract also failed:', e2.message); }
  } else {
    console.log('--- no JSON object found in output');
  }
}
console.log('--- parsed score:', parsed && typeof parsed.score === 'number' ? parsed.score : `NOT A NUMBER (${parsed && parsed.score})`);