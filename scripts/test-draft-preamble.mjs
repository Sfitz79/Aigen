/**
 * Regression test for the two marketing-draft defects measured on 2026-10-11.
 *
 * 1. mergePostLines() turned a model's PREAMBLE into post #1 when the output
 *    contained "POST:" markers further down. Live evidence: three drafts
 *    queued at 13:28 whose whole body was "Here are the revised social media
 *    posts for Facebook and Instagram...".
 * 2. Nothing verified that a queued draft was a caption at all.
 *
 * This test is deliberately LLM-free and deterministic - it exercises the
 * parser/guard logic, not the model.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/test-draft-preamble.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'src/lib/genieTools.js'), 'utf8');

// Pull the two functions out of the module source so they can be tested without
// booting the whole genie runtime (which touches Neon, Ollama and the scheduler).
function extract(name) {
  const start = src.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`${name} not found in genieTools.js`);
  let depth = 0;
  let i = src.indexOf('{', start);
  const open = i;
  for (; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const body = src.slice(start, i + 1);
  return new Function(`${body}; return ${name};`)();
}

const mergePostLines = extract('mergePostLines');
const looksLikeCaption = extract('looksLikeCaption');

let failures = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) {
    failures += 1;
    console.log(`      expected: ${JSON.stringify(expected)}`);
    console.log(`      actual  : ${JSON.stringify(actual)}`);
  }
};

// --- 1. the exact live failure: preamble + real POST: lines ---------------
const chatty = [
  'Here are the revised social media posts for Facebook and Instagram.',
  'These strictly adhere to the **Brand Pillar** of *Custom Gaming PCs*.',
  '',
  'POST: Struggling with your old PC? Our 1440p entry rig is from £1,190 all-in, hand-built and tested in the UK, backed by a 2-year warranty. #CustomPC #UKGaming',
  'POST: Fancy a proper gaming PC without the guesswork? Message us your budget today. #GamingPC',
];
check(
  'preamble before POST: markers is discarded',
  mergePostLines(chatty, 3).length,
  2
);
check(
  'first real post is the caption, not the chatter',
  mergePostLines(chatty, 3)[0].startsWith('Struggling with your old PC?'),
  true
);

// --- 2. legacy behaviour must NOT regress --------------------------------
check(
  'no-prefix output still splits per line',
  mergePostLines(['First caption line that is long enough.', 'Second caption line that is also long enough.'], 3).length,
  2
);

// --- 3. multi-line captions still append as one post --------------------
const multi = [
  'POST: Hook line for a proper gaming build that will not fold under pressure.',
  'Body line explaining the honest pricing and the hand-built process.',
  '#CustomPC #UKGaming',
];
check('multi-line caption stays one post', mergePostLines(multi, 3).length, 1);
check('hashtag line is appended, not a separate post', mergePostLines(multi, 3)[0].includes('#CustomPC'), true);

// --- 4. maxCount still caps posts ----------------------------------------
const many = ['POST: One caption here.', 'POST: Two caption here.', 'POST: Three caption here.'];
check('maxCount caps the batch', mergePostLines(many, 2).length, 2);

// --- 5. the caption guard rejects exactly what the live queue contained ---
const junk = [
  'Here are the revised social media posts for Facebook and Instagram. These strictly adhere to the Brand Pillar.',
  'Here are the tailored social media posts for Facebook and Instagram, strictly adhering to your brand kit.',
  '---',
  '* **Layout:** Split screen or carousel. Left side: screenshot of the product listing. Right side: build photo.',
  // Measured 2026-10-11: this one survived the first round of the guard and was
  // queued as a draft. The model ignored "no labels" and emitted a report.
  '### \u{1F7E3} Post 1: Facebook (Community & Trust Focus)\n\nA long enough body that it would otherwise pass a length check on its own.',
  'Post 1: Facebook\n\nAnother long body paragraph that is long enough to clear the minimum length check.',
];
for (const j of junk) {
  check(`rejects chatter: "${j.slice(0, 42)}..."`, looksLikeCaption(j), false);
}
const good = [
  'Struggling with your old PC? Our 1440p entry rig is from £1,190 all-in, hand-built and tested in the UK, backed by a 2-year warranty. #CustomPC #UKGaming',
  'Building your first PC from scratch? Message us your budget and we will spec it properly — no hidden fees, no shortcuts. #PCBuild #UKGaming',
];
for (const g of good) {
  check(`accepts a real caption: "${g.slice(0, 42)}..."`, looksLikeCaption(g), true);
}

console.log(failures ? `\n${failures} assertion(s) failed.` : '\nAll assertions passed.');
process.exit(failures ? 1 : 0);