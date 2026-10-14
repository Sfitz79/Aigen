/**
 * DIAGNOSTIC - dumps the RAW marketing-generator output for the failing lane so
 * the fix targets the model's actual behaviour instead of a guess.
 *
 * The caption guard now correctly REFUSES to queue model chatter (verified
 * 2026-10-11), but refusing is only half the job: the Boss still ends up with
 * an empty queue. This shows what the model actually returned.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/repro-raw-generator.mjs
 */
import { generateText, llmProviderInfo } from '../src/lib/llm.js';

const info = llmProviderInfo();
console.log(`provider: ${info.provider} (${info.label}) model=${info.model}`);
console.log(`fallbacks: ${info.alternates.map((a) => `${a.id}:${a.available ? 'OK' : a.reason}`).join(', ')}`);

const sys = `You are the senior marketing manager at PCTechGuyOnline (UK custom gaming PC builder). Write 3 distinct social posts about the given topic, each on its own line starting with "POST:". UK English, GBP prices only if supplied, each post a complete caption with 2-4 relevant hashtags, one clear CTA. No labels besides the "POST:" prefix.`;

const prompt = `Topic: UK custom PC buyers are asking: is a custom gaming PC worth it in 2026? REAL SPEC ANCHOR (safe to quote): our 1440p entry gaming rig is 1190 all-in, Asus DUAL OC GeForce RTX 5060 Ti 8GB + AMD Ryzen 5 4500, 32GB DDR5, hand-built in the UK, 2-year warranty.
Platforms: facebook, instagram`;

const t0 = Date.now();
const raw = await generateText({ system: sys, prompt, json: false, temperature: 0.7, maxTokens: 1200, task: 'text' });
console.log(`\n--- raw output, ${Date.now() - t0}ms, ${raw ? raw.length : 0} chars`);
console.log('----------------------------------------');
console.log(raw == null ? '(null/undefined)' : raw);
console.log('----------------------------------------');
const lines = String(raw || '').split(/\r?\n/);
console.log(`lines=${lines.length}  linesStartingWithPOST=${lines.filter((l) => /^POST:\s*/i.test(l.trim())).length}`);
console.log('first 5 lines:');
for (const l of lines.slice(0, 5)) console.log(`  | ${l.slice(0, 120)}`);