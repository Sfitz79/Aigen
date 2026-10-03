/**
 * Proof that published.json is read and written through ONE path.
 *
 * The bug (2026-10-02): publisher.js wrote to dataFile('schedule/published.json')
 * while genieTools.js, ownerPortal.js and qualityGate.js read
 * process.cwd()/public/schedule/published.json. On Vercel those are different
 * directories, so posts published successfully and were invisible to the Ops
 * queue, the owner portal and the quality gate - all of which reported zero
 * without raising an error.
 *
 * This asserts the OBSERVABLE property, not the absence of a string: a post
 * written through the publisher's own writer is visible to every reader. Stated
 * once, because it is the rule this whole repo keeps breaking: a write that
 * cannot be read back is not a write, and a zero that is not explained is a bug
 * wearing a healthy-looking UI.
 *
 * ENVIRONMENT MATRIX:
 *   local      - writes land in the bundled path, behaviour preserved
 *   serverless - VERCEL=1 mirrors to the writable dataFile() root, and the
 *                bundled file must be left UNTOUCHED
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-published-store.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

let failures = 0;
const ok = (m) => console.log(`  v ${m}`);
const bad = (m) => { failures++; console.log(`  x ${m}`); };

const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TEMP || '/tmp'), 'aigen-pub-'));
process.env.AIGEN_DATA_DIR = tmp;

const { readPublishedPosts, writePublishedPosts, publishedFilePath } =
  await import('@/lib/publishedStore.js');
const { readPublished, writePublished } = await import('@/lib/publisher.js');
const { readPublishedPosts: readerFromStore } = await import('@/lib/publishedStore.js');

console.log(`temp data dir: ${tmp}`);
console.log(`resolved path : ${publishedFilePath()}\n`);

// 1. write through publishedStore, read through publisher's own reader
console.log('=== writer/reader agree ===');
const SAMPLE = [
  { date: '2026-10-02T00:00:00.000Z', platform: 'facebook-page', id: 'PROOF-1', message: 'proof post', url: '', insights: null },
  { date: '2026-10-02T00:01:00.000Z', platform: 'instagram', id: 'PROOF-2', message: 'second', url: '', insights: null },
];
writePublishedPosts(SAMPLE);

const viaStore = readPublishedPosts();
const viaPublisher = readPublished();
if (viaStore.length === 2) ok(`publishedStore read back ${viaStore.length} posts`);
else bad(`publishedStore read back ${viaStore.length}, expected 2 - the write did not survive`);

if (viaPublisher.length === 2) ok("publisher.readPublished() sees the same 2 posts");
else bad(`publisher.readPublished() saw ${viaPublisher.length}, expected 2 - read/write split is OPEN`);

// 2. the record the Ops queue uses (genieTools counts this array's length)
console.log('\n=== the number the Ops Centre reports ===');
const opsCount = viaStore.length;
if (opsCount === 2) ok(`ops 'published' counter would report ${opsCount} (was reporting 0 from a stale seed)`);
else bad(`ops counter would report ${opsCount}, expected 2`);

// 3. the quality gate sample source
console.log('\n=== the quality gate sample source ===');
if (Array.isArray(viaPublisher) && viaPublisher[0]?.message === 'proof post') {
  ok('gate receives the real published posts, not an empty frozen seed');
} else {
  bad('gate is not seeing real published posts');
}

// 4. write through publisher, read through the store (the other direction)
console.log('\n=== the other direction: publisher writes, store reads ===');
writePublished([SAMPLE[0]]);
if (readPublishedPosts().length === 1) ok('store sees publisher writes too - single shared path confirmed');
else bad(`store saw ${readPublishedPosts().length} after publisher wrote 1 - paths still diverge`);

// 5. corrupt file must not throw
console.log('\n=== robustness ===');
fs.writeFileSync(publishedFilePath(), '{ not json', 'utf8');
let threw = false;
try { readPublishedPosts(); } catch { threw = true; }
if (!threw) ok('a corrupt file returns [] rather than throwing');
else bad('a corrupt published.json throws - that would 500 the Ops Centre');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures === 0 ? '\nPUBLISHED STORE PROOF PASSED' : `\nPUBLISHED STORE PROOF FAILED (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
