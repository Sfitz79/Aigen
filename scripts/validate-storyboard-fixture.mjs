import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(here, 'fixtures', 'apex-4k-3-storyboard.json');

const { parseStoryboard, h3FrameCount, h3Canvas, H3 } = await import(
  pathToFileURL(path.join(here, '..', 'src', 'lib', 'storyboard.js')).href
);

const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const parsed = await parseStoryboard(fixture.storyboard);
const scenes = parsed.scenes || [];

let fail = 0;
const bad = (m) => { fail += 1; console.log('  FAIL ' + m); };
const ok = (m) => console.log('  ok   ' + m);

console.log('=== storyboard parse: ' + fixture.id + ' ===');
console.log('title       : ' + JSON.stringify(parsed.title));
console.log('scenes      : ' + scenes.length);
console.log('totalSeconds: ' + parsed.totalSeconds);
console.log('voiceover   : ' + parsed.voiceover.length + ' chars, ' + parsed.voiceover.split(/\s+/).filter(Boolean).length + ' words');
console.log('music       : ' + (parsed.musicBrief || ''));
console.log('brandLine   : ' + (parsed.brandLine || ''));

if (scenes.length !== 11) bad('expected 11 scenes, got ' + scenes.length);
else ok('11 scenes');

scenes.forEach((s, i) => {
  if (!s.shot) bad('scene ' + s.n + ' has no shot');
  if (!s.overlay) bad('scene ' + s.n + ' has no overlay');
  const n = i + 1;
  const img = fixture.sceneImages.find((x) => x.scene === n);
  if (!img) bad('scene ' + n + ' has no sceneImages entry');
  if (!/^\/uploads\//.test(img?.url || '')) bad('scene ' + n + ' anchor url not /uploads/: ' + img?.url);
});
if (!fail) ok('every scene has a shot, an overlay and a /uploads/ anchor');

// Duration accounting, exactly as the pipeline does it.
const secs = scenes.map((s) => s.seconds);
const total = parsed.totalSeconds;
const frames = secs.map((s) => h3FrameCount(s));
const totalFrames = frames.reduce((a, b) => a + b, 0);
console.log('per-scene s : ' + secs.join(', '));
console.log('total s     : ' + total.toFixed(3) + ' (H3 max ' + H3.maxTotalSeconds + ')');
console.log('per-scene fr: ' + frames.join(', '));
console.log('total frames: ' + totalFrames);
if (total > H3.maxTotalSeconds) bad('total ' + total + 's exceeds H3 max ' + H3.maxTotalSeconds);
else ok('total duration within H3 limits');
if (secs.some((s) => s > H3.maxSecondsPerScene)) bad('a scene exceeds H3 max seconds');
else ok('every scene within H3 per-scene limit');
if (new Set(frames).size !== 1) bad('frame counts differ across scenes: ' + frames.join(', '));
else ok('all scenes snap to the same frame count (' + frames[0] + ')');

const [w, h] = h3Canvas(1344, 768);
console.log('canvas      : ' + w + 'x' + h);
if (w !== 1344 || h !== 768) bad('canvas ' + w + 'x' + h + ' is not the requested 1344x768');
else ok('canvas 1344x768');

// Copy rules that must NOT be violated by customer-facing overlay text.
const allText = scenes.map((s) => s.overlay || '').join(' | ');
for (const [label, re] of [
  ['per-part price breakdown', /£\s?\d+(?:\.\d{2})?\s*(?:CPU|GPU|RAM|SSD|PSU|board|cooler|case)/i],
  ['free delivery claim', /free\s+deliver/i],
  ['undeliverable catalogue name', /Apex 4K/i],
  ['unsourced fps/benchmark claim', /\d+\s?fps|frames per second/i],
  ['unmeasured clearance figure', /\d+\s?mm\s?(?:clearance|GPU|radiator|cooler)/i],
]) {
  if (re.test(allText)) bad('overlay copy violates: ' + label);
  else ok('no ' + label);
}
if (!/£2,787\.78/.test(allText)) bad('the verified complete price £2,787.78 is missing from the overlays');
else ok('verified complete price £2,787.78 present');
if (!/pctechguy\.app/.test(allText)) bad('no CTA to the builder');
else ok('CTA to the builder present');

console.log(fail ? '\nRESULT: ' + fail + ' FAILURE(S)' : '\nRESULT: ALL CHECKS PASSED');
process.exit(fail ? 1 : 0);
