/**
 * Reproduces the Boss's EXACT failing path: a draft WITH an attached image.
 *
 * Why: gateProduction on the draft WITHOUT media returned 62/62/62/62 and then
 * 65/96/68 - it passes. The Boss's failures were always on drafts where he had
 * attached an image. The worker prompt grows by the media ground-truth block
 * when an image is present, so the attached-image path is the one that has
 * never been measured in isolation.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/repro-gate-with-image.mjs [runs]
 */
import fs from 'node:fs';
import path from 'node:path';
import { gateProduction } from '../src/lib/qualityGate.js';

const RUNS = Number(process.argv[2] || 3);

// The Boss's ACTUAL live draft (measured from .local/boss-inbox.json):
//   imageUrl = /uploads/1791731525559-Designer__2_.jpeg
//   message  = "### 🟣 Post 1: Facebook (Community & Trust Focus)"  <- 49 chars, a
//   markdown heading with NO body. That is what the gate is refusing.
const IMAGE = process.env.IMG || '/uploads/1791731525559-Designer__2_.jpeg';
const abs = path.join(process.cwd(), 'public', IMAGE.replace(/^\//, ''));
console.log(`image: ${IMAGE}`);
console.log(`on disk: ${fs.existsSync(abs)} ${fs.existsSync(abs) ? `${Math.round(fs.statSync(abs).size / 1024)} KB` : ''}`);

const CONTENT = process.env.CAP || '### 🟣 Post 1: Facebook (Community & Trust Focus)';

const TOPIC = 'UK custom PC buyers are asking: is a custom gaming PC worth it in 2026? REAL SPEC ANCHOR (verified 2026-10-11): our 1440p entry gaming rig is £1,190 all-in, Asus DUAL OC GeForce RTX 5060 Ti 8GB + AMD Ryzen 5 4500, 32GB DDR5, hand-built in the UK, 2-year warranty';

for (let n = 1; n <= RUNS; n += 1) {
  const t0 = Date.now();
  let v;
  try {
    v = await gateProduction({
      content: CONTENT,
      media: { imageUrl: IMAGE, videoUrl: '' },
      platforms: ['facebook-page', 'instagram'],
      topic: TOPIC,
      kind: 'marketing',
    });
  } catch (e) {
    console.log(`run ${n}: THREW after ${Date.now() - t0}ms - ${e?.message || e}`);
    continue;
  }
  const unusable = (v.integrity?.issues || []).some((i) => /no usable result/i.test(i));
  console.log(
    `run ${n}: ${Date.now() - t0}ms score=${v.score} stage=${v.stage} passed=${v.passed} ` +
    `unusableResult=${unusable} mediaStatus=${v.integrity?.media?.status ?? 'n/a'}`
  );
  if (v.score < 70) {
    for (const i of (v.integrity?.issues || []).slice(0, 3)) console.log(`    issue: ${String(i).slice(0, 160)}`);
  }
}