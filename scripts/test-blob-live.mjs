/**
 * LIVE integration test against the real private Vercel Blob store.
 *
 * Run:  node --no-warnings scripts/test-blob-live.mjs
 *
 * This is the part the unit proofs cannot do: prove that the store behaves the
 * way the design assumes. Every claim in mediaStore.js rests on two properties of
 * a PRIVATE store, and both are asserted here against the real service rather
 * than against a mock:
 *
 *   1. put() with access:'private' succeeds and returns a `.private.` URL.
 *   2. That URL is NOT anonymously fetchable. If this ever became fetchable,
 *      the signed media route would be decorative - the bytes would already be
 *      public - so this assertion is the one that actually protects the design.
 *
 * It cleans up after itself.
 */
import { put, del, head } from '@vercel/blob';

const TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const STORE = process.env.BLOB_STORE_ID;

let passed = 0, failed = 0;
const ok = (m) => { passed++; console.log(`  v ${m}`); };
const bad = (m) => { failed++; console.log(`  x ${m}`); };

if (!TOKEN || !STORE) {
  console.error('  x BLOB_READ_WRITE_TOKEN / BLOB_STORE_ID not set - cannot run the live test.');
  process.exit(1);
}

const pathname = `videos/selftest-${Date.now()}.mp4`;
let blobUrl = null;

console.log('=== 1. upload to the private store ===');
try {
  // A few bytes tagged video/mp4. This test is about access control, not codecs;
  // a real publish would carry real footage.
  const bytes = new Uint8Array([...Buffer.from('00000018667479706d703432', 'hex'), ...Buffer.alloc(512)]);
  const res = await put(pathname, bytes, {
    access: 'private',
    addRandomSuffix: true,
    contentType: 'video/mp4',
    token: TOKEN,
    storeId: STORE,
  });
  blobUrl = res.url;
  ok(`uploaded -> ${res.pathname}`);
} catch (e) {
  bad(`upload failed: ${e.message}`);
}

console.log('\n=== 2. the returned URL is a PRIVATE one ===');
{
  const isPrivate = /\.private\.blob\.vercel-storage\.com\//.test(blobUrl || '');
  isPrivate ? ok('URL host is *.private.blob.vercel-storage.com') : bad(`expected a private URL, got ${blobUrl}`);
  const isPublic = /\.public\.blob\.vercel-storage\.com\//.test(blobUrl || '');
  isPublic ? bad('URL is PUBLIC - the store is not private!') : ok('not a public blob URL');
}

console.log('\n=== 3. head() works with the token ===');
{
  try {
    const meta = await head(blobUrl, { token: TOKEN, storeId: STORE });
    ok(`head succeeded, size=${meta.size}, type=${meta.contentType}`);
    if (meta.contentType !== 'video/mp4') bad(`expected video/mp4, got ${meta.contentType}`);
    else ok('content type preserved');
  } catch (e) {
    bad(`head failed: ${e.message}`);
  }
}

console.log('\n=== 4. THE IMPORTANT ONE: anonymous fetch must FAIL ===');
{
  let fetched = false, status = 'n/a';
  try {
    const r = await fetch(blobUrl);
    status = r.status;
    if (r.ok) { fetched = true; await r.arrayBuffer(); }
  } catch (e) {
    status = `threw ${e.message}`;
  }
  if (fetched) {
    bad(`SECURITY: the blob was downloadable by anyone (HTTP ${status}) - private storage is not behaving as assumed`);
  } else {
    ok(`anonymous fetch refused (${status}) - bytes are genuinely private`);
  }
}

console.log('\n=== 5. authenticated fetch DOES work (so our proxy can serve it) ===');
{
  try {
    const r = await fetch(blobUrl, { headers: { Authorization: `Bearer ${TOKEN}` } });
    if (!r.ok) { bad(`authenticated fetch returned ${r.status}`); }
    else {
      const buf = await r.arrayBuffer();
      buf.byteLength > 0 ? ok(`authenticated fetch returned ${buf.byteLength} bytes`) : bad('empty body');
    }
  } catch (e) {
    bad(`authenticated fetch threw: ${e.message}`);
  }
}

console.log('\n=== 6. ranged fetch works (TikTok needs 206) ===');
{
  try {
    const r = await fetch(blobUrl, { headers: { Authorization: `Bearer ${TOKEN}`, Range: 'bytes=0-9' } });
    if (r.status === 206) ok(`ranged fetch returned 206 as TikTok expects`);
    else bad(`ranged fetch returned ${r.status}, expected 206`);
  } catch (e) {
    bad(`ranged fetch threw: ${e.message}`);
  }
}

console.log('\n=== 7. cleanup ===');
if (blobUrl) {
  try {
    await del(blobUrl, { token: TOKEN });
    ok('test blob deleted - no test data left in the store');
  } catch (e) {
    bad(`cleanup failed, delete manually: ${blobUrl} (${e.message})`);
  }
}

console.log(`\n${failed === 0 ? 'LIVE BLOB TEST PASSED' : 'LIVE BLOB TEST FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);