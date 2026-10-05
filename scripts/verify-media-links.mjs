/**
 * Signed media link + publish-registry proof.
 *
 * Run:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-media-links.mjs
 *
 * WHY THIS IS A SEPARATE PROOF. /api/public/media is a PUBLIC endpoint by
 * necessity: TikTok fetches it anonymously and the URL must be on the verified
 * domain. The only thing standing between "public media route" and "anyone can
 * download any file in your studio" is the signature in mediaLinks.js.
 *
 * Every case below is a way that gate could be wrong. A verifier that only tested
 * the happy path would pass just as happily if the MAC covered only the pathname,
 * or only the expiry - both of which still look correct until an attacker uses it.
 */
import { createSignedMediaUrl, verifySignedMedia, mediaSigningKey, MAX_TTL_SECONDS } from '@/lib/mediaLinks.js';

let passed = 0;
let failed = 0;
const ok = (m) => { passed++; console.log(`  v ${m}`); };
const bad = (m) => { failed++; console.log(`  x ${m}`); };
const eq = (a, b, m) => (Object.is(a, b) ? ok(`${m} = ${JSON.stringify(a)}`) : bad(`${m} is ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`));

const PASSWORD = 'correct-horse-battery-staple';
const ORIGIN = 'https://aigen.pctechguy.app';
const PATHNAME = 'videos/build-walkthrough-abc123.mp4';

console.log('=== a genuine link round-trips ===');
{
  const minted = await createSignedMediaUrl({ pathname: PATHNAME, origin: ORIGIN, authPassword: PASSWORD });
  eq(minted.ok, true, 'link minted');
  const u = new URL(minted.url);
  eq(u.origin, ORIGIN, 'link is on the verified domain');
  eq(u.pathname, '/api/public/media', 'link targets the media route');
  eq(u.searchParams.get('p'), PATHNAME, 'pathname carried');
  const v = await verifySignedMedia({ pathname: u.searchParams.get('p'), expiresAt: u.searchParams.get('exp'), sig: u.searchParams.get('sig'), authPassword: PASSWORD });
  eq(v.ok, true, 'genuine link verifies');
  eq(v.pathname, PATHNAME, 'resolves to the right pathname');
}

console.log('\n=== an unsigned request is refused (this IS the open-door test) ===');
{
  for (const [label, args] of [
    ['no sig', { pathname: PATHNAME, expiresAt: String(Math.floor(Date.now() / 1000) + 600) }],
    ['empty sig', { pathname: PATHNAME, expiresAt: String(Math.floor(Date.now() / 1000) + 600), sig: '' }],
    ['garbage sig', { pathname: PATHNAME, expiresAt: String(Math.floor(Date.now() / 1000) + 600), sig: 'deadbeef' }],
  ]) {
    const v = await verifySignedMedia({ ...args, authPassword: PASSWORD });
    eq(v.ok, false, `${label} refused`);
    eq(v.status, 401, `${label} -> 401`);
  }
  const none = await verifySignedMedia({ authPassword: PASSWORD });
  eq(none.ok, false, 'no parameters at all refused');
}

console.log('\n=== the signature is bound to the FILE ===');
{
  // Swap the pathname, keep the signature. If the MAC covered only the expiry
  // this would pass, and any signed link would unlock any other video.
  const minted = await createSignedMediaUrl({ pathname: PATHNAME, origin: ORIGIN, authPassword: PASSWORD });
  const u = new URL(minted.url);
  const v = await verifySignedMedia({
    pathname: 'videos/someone-elses-valuable-export.mp4',
    expiresAt: u.searchParams.get('exp'),
    sig: u.searchParams.get('sig'),
    authPassword: PASSWORD,
  });
  eq(v.ok, false, 'a signature for one file does not open another');
  eq(v.status, 401, 'refused with 401');
}

console.log('\n=== the signature is bound to the EXPIRY ===');
{
  // Extend the lifetime, keep the signature. If the MAC covered only the
  // pathname this would grant a permanently-public link.
  const minted = await createSignedMediaUrl({ pathname: PATHNAME, origin: ORIGIN, authPassword: PASSWORD });
  const u = new URL(minted.url);
  const later = String(Number(u.searchParams.get('exp')) + 86400);
  const v = await verifySignedMedia({ pathname: PATHNAME, expiresAt: later, sig: u.searchParams.get('sig'), authPassword: PASSWORD });
  eq(v.ok, false, 'extending the expiry invalidates the signature');
}

console.log('\n=== expired links are refused ===');
{
  const minted = await createSignedMediaUrl({ pathname: PATHNAME, origin: ORIGIN, authPassword: PASSWORD });
  const u = new URL(minted.url);
  const v = await verifySignedMedia({
    pathname: PATHNAME, expiresAt: u.searchParams.get('exp'), sig: u.searchParams.get('sig'),
    authPassword: PASSWORD, nowSec: Number(u.searchParams.get('exp')) + 1,
  });
  eq(v.ok, false, 'expired link refused');
  eq(v.status, 401, 'refused with 401');
}

console.log('\n=== TTL is clamped, not trusted from the caller ===');
{
  const greedy = await createSignedMediaUrl({ pathname: PATHNAME, origin: ORIGIN, authPassword: PASSWORD, ttlSeconds: 60 * 60 * 24 * 365 });
  const u = new URL(greedy.url);
  const life = Number(u.searchParams.get('exp')) - Math.floor(Date.now() / 1000);
  ok(`one-year request clamped to ${life}s (cap ${MAX_TTL_SECONDS}s)`);
  eq(life <= MAX_TTL_SECONDS, true, 'TTL respects the cap');
  const negative = await createSignedMediaUrl({ pathname: PATHNAME, origin: ORIGIN, authPassword: PASSWORD, ttlSeconds: -99999 });
  const un = new URL(negative.url);
  eq(Number(un.searchParams.get('exp')) > Math.floor(Date.now() / 1000), true, 'negative TTL still yields a future expiry');
}

console.log('\n=== the key is derived, so a wrong password cannot mint or verify ===');
{
  const minted = await createSignedMediaUrl({ pathname: PATHNAME, origin: ORIGIN, authPassword: PASSWORD });
  const u = new URL(minted.url);
  const v = await verifySignedMedia({
    pathname: PATHNAME, expiresAt: u.searchParams.get('exp'), sig: u.searchParams.get('sig'),
    authPassword: 'not-the-password',
  });
  eq(v.ok, false, 'a link signed with the real password fails under another');
}

console.log('\n=== FAIL CLOSED with no signing key ===');
{
  for (const pwd of ['', '   ', undefined, null]) {
    const minted = await createSignedMediaUrl({ pathname: PATHNAME, origin: ORIGIN, authPassword: pwd });
    eq(minted.ok, false, `no password (${JSON.stringify(pwd)}) refuses to MINT`);
    const v = await verifySignedMedia({ pathname: PATHNAME, expiresAt: String(Math.floor(Date.now() / 1000) + 60), sig: 'x', authPassword: pwd });
    eq(v.ok, false, `no password (${JSON.stringify(pwd)}) refuses to VERIFY`);
    eq(v.status, 503, 'and reports 503 (not configured), not 401');
  }
}

console.log('\n=== the signing key is domain-separated from session auth ===');
{
  const a = await mediaSigningKey(PASSWORD);
  const b = await mediaSigningKey(PASSWORD);
  eq(a === b, true, 'derivation is deterministic');
  eq(a.length, 64, 'derivation yields a full-length hex key');
  eq(a === PASSWORD, false, 'the key is NOT the raw password');
  const other = await mediaSigningKey(`${PASSWORD}x`);
  eq(a === other, false, 'a different password derives a different key');
}

console.log(`\n${failed === 0 ? 'MEDIA LINK PROOF PASSED' : 'MEDIA LINK PROOF FAILED'} - ${passed} passed, ${failed} failed`);

// ---------------------------------------------------------------------------
// The registry is the other half of the open-door question: the signature proves
// a link was MINTED, but resolvePublishedVideo() is what confines the route to
// media we actually chose to publish. It accepts an opaque id, never a path, so
// traversal is structurally impossible - and that claim needs exercising.
// ---------------------------------------------------------------------------
import { registerPublishedVideo, resolvePublishedVideo } from '@/lib/publishedMedia.js';

console.log('\n=== the registry refuses anything that is not publishable video ===');
{
  const ours = 'https://u3lptkrtepfrjaza.private.blob.vercel-storage.com/videos/x.mp4';
  const reg = registerPublishedVideo({ blobUrl: ours, filename: 'build.mp4' });
  ok(`registered a real private-store mp4 as ${reg.id}`);

  const found = await resolvePublishedVideo(reg.id);
  eq(found && found.url, ours, 'round-trips to the same blob URL');

  for (const bad of [
    ['.pdf', 'report.pdf'], ['.csv', 'leads.csv'], ['.env', '.env'],
    ['.json', 'brand-knowledge.json'], ['.txt', 'notes.txt'], ['no ext', 'README'],
  ]) {
    let threw = false;
    try { registerPublishedVideo({ blobUrl: ours, filename: bad[1] }); } catch { threw = true; }
    eq(threw, true, `refuses ${bad[0]} (only video is publishable)`);
  }
}

console.log('\n=== the registry refuses a blob URL outside our private store ===');
{
  // Without this, the route could be aimed at an arbitrary URL and used as an
  // open proxy - "signed" would still mean "signed by us, pointing anywhere".
  for (const [label, url] of [
    ['a public blob url', 'https://u3lptkrtepfrjaza.public.blob.vercel-storage.com/videos/x.mp4'],
    ['an unrelated host', 'https://example.com/anything.mp4'],
    ['a local file', 'file:///etc/passwd'],
  ]) {
    let threw = false;
    try { registerPublishedVideo({ blobUrl: url, filename: 'x.mp4' }); } catch { threw = true; }
    eq(threw, true, `refuses ${label}`);
  }
}

console.log('\n=== unknown ids resolve to null, never to a guess ===');
{
  for (const id of ['', '   ', '../../etc/passwd', 'm_does_not_exist', 'null', 'undefined']) {
    const r = await resolvePublishedVideo(id);
    eq(r, null, `"${id}" resolves to null`);
  }
}

console.log(`\n${failed === 0 ? 'MEDIA LINK + REGISTRY PROOF PASSED' : 'MEDIA LINK + REGISTRY PROOF FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);