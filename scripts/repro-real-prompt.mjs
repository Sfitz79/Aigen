/**
 * DIAGNOSTIC - reproduces the REAL marketing generation prompt (full brand
 * context, the actual `sys` string from createPostsAndSchedule) and reports
 * prompt size and whether POST: lines came back.
 *
 * repro-raw-generator.mjs used a SHORT prompt and the model behaved perfectly:
 * 3 clean POST: lines, correct anchor. So the defect is NOT the model and NOT
 * the parser - it is specific to the production prompt. This isolates which
 * part of it.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/repro-real-prompt.mjs
 */
import { generateText } from '../src/lib/llm.js';
import { productionContext } from '../src/lib/qualityGate.js';

const NO_SPEC_HALLUCINATION = '(never invent prices, specs or benchmark numbers)';

const prodCtx = productionContext();
const brandProof = '';
const sys =
  `You are the senior marketing manager at PCTechGuyOnline (UK custom gaming PC builder). Write 3 distinct social posts about the given topic, each on its own line starting with "POST:". Make them varied angles (hook, spec/benchmark, deal/value, story/behind-the-scenes, testimonial, educational). UK English, £ prices only if supplied, each post a complete caption with 2-4 relevant hashtags, one clear CTA to PCTechGuyOnline. Mention the brand's real differentiators: hand-built & tested, free build/testing, 2-year warranty. ${NO_SPEC_HALLUCINATION} No labels besides the "POST:" prefix.
${brandProof}${prodCtx}
Follow the brand voice, DO list and avoid the DON'T list strictly. Match the tone, structure and quality standard of previous advert samples.
SPEC GROUNDING (MANDATORY): if the topic contains a REAL SPEC ANCHOR, EVERY post MUST quote that exact named spec and price verbatim. Never write vague praise without naming the exact CPU+GPU+price in the same post.
SCORING-RUBRIC REMINDER: (1) enthusiastic, energetic UK-mate tone; (2) concrete brand USPs; (3) exact verified CPU+GPU+£price; (4) unmistakable promotional CTA with a pctechguyonline.com link.`;

const prompt = `Topic: UK custom PC buyers are asking: is a custom gaming PC worth it in 2026? REAL SPEC ANCHOR (safe to quote - verified 2026-10-11): our 1440p entry gaming rig is £1,190 all-in, Asus DUAL OC GeForce RTX 5060 Ti 8GB + AMD Ryzen 5 4500 with 32GB DDR5, hand-built in the UK, 2-year warranty
Platforms: facebook, instagram`;

console.log(`system prompt: ${sys.length} chars (~${Math.round(sys.length / 4)} tokens)`);
console.log(`user prompt  : ${prompt.length} chars`);

const t0 = Date.now();
// Same call shape as llmWrite(): no task, no maxTokens, json=false.
const raw = await generateText({ system: sys, prompt, temperature: 0.8, json: false });
const ms = Date.now() - t0;

console.log(`\n--- raw output ${ms}ms, ${raw ? raw.length : 0} chars`);
console.log('----------------------------------------');
console.log(raw == null ? '(null/undefined)' : String(raw).slice(0, 2500));
console.log('----------------------------------------');
const lines = String(raw || '').split(/\r?\n/);
const postLines = lines.filter((l) => /^POST:\s*/i.test(l.trim()));
console.log(`lines=${lines.length}  linesStartingWithPOST=${postLines.length}`);
console.log('first 3 lines:');
for (const l of lines.slice(0, 3)) console.log(`  | ${l.slice(0, 140)}`);
console.log(postLines.length >= 3 ? '\nOK: parser would yield 3 posts.' : '\nPROBLEM: parser would yield < 3 usable posts.');