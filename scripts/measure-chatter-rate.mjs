/**
 * Measures how often the REAL marketing generator emits model chatter instead
 * of captions, and what shape the chatter takes.
 *
 * MEASURED SO FAR: with the caption guard in place the lane fails loudly
 * ("no real captions, nothing queued") rather than queuing junk - correct, but
 * it leaves the Boss with an empty queue. A short-prompt control call returns
 * 3 clean POST: lines every time, and the full production prompt also returned 3
 * clean POST: lines once. So the failure is intermittent and prompt-dependent.
 * Before changing prompts on a hunch, measure how often it happens.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/measure-chatter-rate.mjs [runs]
 */
import fs from 'node:fs';
import path from 'node:path';
import { generateText } from '../src/lib/llm.js';
import { productionContext } from '../src/lib/qualityGate.js';

const RUNS = Number(process.argv[2] || 5);

function extract(names, src) {
  const body = names
    .map((name) => {
      const start = src.indexOf(`function ${name}(`);
      if (start === -1) throw new Error(`${name} not found`);
      let depth = 0;
      let i = src.indexOf('{', start);
      for (; i < src.length; i += 1) {
        if (src[i] === '{') depth += 1;
        else if (src[i] === '}') { depth -= 1; if (depth === 0) break; }
      }
      return src.slice(start, i + 1);
    })
    .join('\n');
  return new Function(`${body}; return ${names[names.length - 1]};`)();
}
const genieSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/genieTools.js'), 'utf8');
const mergePostLines = extract(['mergePostLines'], genieSrc);
const separateCaptions = extract(['looksLikeCaption', 'separateCaptions'], genieSrc);

const prodCtx = productionContext();
const sys =
  `You are the senior marketing manager at PCTechGuyOnline (UK custom gaming PC builder). Write 3 distinct social posts about the given topic, each on its own line starting with "POST:". Make them varied angles (hook, spec/benchmark, deal/value, story/behind-the-scenes, testimonial, educational). UK English, £ prices only if supplied, each post a complete caption with 2-4 relevant hashtags, one clear CTA to PCTechGuyOnline. Mention the brand's real differentiators: hand-built & tested, free build/testing, 2-year warranty. (never invent prices, specs or benchmark numbers) No labels besides the "POST:" prefix.
${prodCtx}
Follow the brand voice, DO list and avoid the DON'T list strictly. Match the tone, structure and quality standard of previous advert samples.
SPEC GROUNDING (MANDATORY): if the topic contains a REAL SPEC ANCHOR, EVERY post MUST quote that exact named spec and price verbatim. Never write vague praise without naming the exact CPU+GPU+price in the same post.
SCORING-RUBRIC REMINDER: (1) enthusiastic, energetic UK-mate tone; (2) concrete brand USPs; (3) exact verified CPU+GPU+£price; (4) unmistakable promotional CTA with a pctechguyonline.com link.`;

const prompt = `Topic: UK custom PC buyers are asking: is a custom gaming PC worth it in 2026? REAL SPEC ANCHOR (safe to quote - verified 2026-10-11): our 1440p entry gaming rig is £1,190 all-in, Asus DUAL OC GeForce RTX 5060 Ti 8GB + AMD Ryzen 5 4500 with 32GB DDR5, hand-built in the UK, 2-year warranty
Platforms: facebook, instagram`;

console.log(`system prompt: ${sys.length} chars`);
let clean = 0;
let chatter = 0;
for (let n = 1; n <= RUNS; n += 1) {
  const raw = String(await generateText({ system: sys, prompt, temperature: 0.8, json: false }) || '');
  const rawLines = raw.split(/\r?\n/).map((l) => l.trim());
  const posts = mergePostLines(rawLines, 3);
  const { kept, rejected } = separateCaptions(posts);
  const status = kept.length >= 3 ? 'CLEAN' : 'CHATTER';
  if (kept.length >= 3) clean += 1; else chatter += 1;
  console.log(
    `\nrun ${n} [${status}] rawLines=${rawLines.length} postsParsed=${posts.length} kept=${kept.length} rejected=${rejected.length}`
  );
  console.log(`  raw first line: ${JSON.stringify((rawLines[0] || '').slice(0, 110))}`);
  for (const r of rejected.slice(0, 2)) console.log(`  rejected: ${JSON.stringify(String(r).slice(0, 110))}`);
}
console.log(`\nRESULT: clean=${clean}/${RUNS}  chatter=${chatter}/${RUNS}`);
console.log(chatter ? 'The chatter path is real and must be fixed, not just guarded.' : 'No chatter observed in this sample - the guard stays as a safety net.');