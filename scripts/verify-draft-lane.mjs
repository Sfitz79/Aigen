/**
 * END-TO-END PROOF (2026-10-11) - drives the REAL marketing draft lane
 * (createPostsAndSchedule) with the corrected spec anchor and shows that the
 * Boss Inbox now receives actual captions instead of model chatter.
 *
 * This is the verification that matters: the parser and caption guard were fixed
 * in isolation by a unit test, but the claim is "the Boss can now approve and
 * publish something". Only running the real generator settles it.
 *
 * It writes real drafts into the live queue - that is the point. Every queued
 * draft is Boss-approvable (mandate 15: draft-first, Boss attaches the image).
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-draft-lane.mjs
 */
import { createPostsAndSchedule } from '../src/lib/genieTools.js';
import { readInbox } from '../src/lib/bossInbox.js';

const ANCHOR = '£1,190';
const TOPIC = `UK custom PC buyers are asking: is a custom gaming PC actually worth it in 2026, and what should I check before I spend? REAL SPEC ANCHOR (safe to quote - verified 2026-10-11 against the live shop catalog): our 1440p entry gaming rig is ${ANCHOR} all-in, built around an Asus DUAL OC GeForce RTX 5060 Ti 8GB + AMD Ryzen 5 4500 with 32GB DDR5, hand-built in the UK, no hidden extras and a 2-year warranty`;

const SPECS = `FULL BUILD SPEC (${ANCHOR} all-in):
CPU: AMD Ryzen 5 4500
GPU: Asus DUAL OC GeForce RTX 5060 Ti 8GB
RAM: ADATA XPG SPECTRIX D35G RGB 32 GB
STORAGE: Patriot P210 512GB
PSU: Gigabyte P850GM 850W
CASE: Montech AIR 100 ARGB
MOTHERBOARD: Gigabyte A520M K V2
COOLER: ID-COOLING FROSTFLOW X`;

const before = readInbox().length;
console.log(`drafts in queue before: ${before}`);

const t0 = Date.now();
let res;
try {
  res = await createPostsAndSchedule({
    topic: TOPIC,
    count: 3,
    platforms: ['facebook', 'instagram'],
    media: 'image',
    kind: 'marketing',
    specs: SPECS,
  });
} catch (e) {
  console.log(`GENERATOR REFUSED (${Date.now() - t0}ms): ${e?.message || e}`);
  console.log('That is the fail-loud path working - nothing was queued.');
  process.exit(1);
}
console.log(`generator returned in ${Date.now() - t0}ms`);
console.log(`text: ${res.text}`);

const after = readInbox();
const added = after.slice(0, after.length - before);
console.log(`\ndrafts in queue after: ${after.length}  (new: ${after.length - before})`);

let chatter = 0;
for (const d of after.filter((x) => x.status === 'awaiting-image')) {
  const body = String(d.message || '');
  const isChatter = body.trim().length < 40
    || /^(here (are|is)|sure\b|certainly|below are|these (posts?|captions?))/i.test(body.trim());
  if (isChatter) chatter += 1;
  console.log(`\n--- ${d.id} ${isChatter ? '[CHATTER!]' : '[real caption]'}`);
  console.log(body.slice(0, 420));
}
console.log(`\nawaiting-image chatter count: ${chatter}${chatter ? '  <-- STILL BROKEN' : '  <-- clean'}`);
process.exit(chatter ? 1 : 0);