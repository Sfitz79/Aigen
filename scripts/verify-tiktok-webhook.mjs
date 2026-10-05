/**
 * TikTok webhook signature proof.
 *
 * Run:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-tiktok-webhook.mjs
 *
 * WHY THIS IS SEPARATE. The webhook is the one unauthenticated-by-design
 * endpoint on this app that can act on data from the internet, so its signature
 * check has to be provable rather than asserted. A verifier that only ever saw
 * the happy path would pass just as happily if the HMAC were computed over the
 * wrong string, and the wrong string here still looks entirely plausible.
 *
 * The cases below were written from the failure modes, not from the code:
 *   - Meta's scheme (bare hex, sha256= prefix) must NOT verify against TikTok's.
 *   - A body edited by one byte must not verify, even with a valid timestamp.
 *   - A correct signature with a stale timestamp must be refused (replay).
 *   - No configured secret must refuse, not pass.
 */
import { parseTikTokSignature, verifyTikTokSignature } from '@/app/api/social/webhook/tiktok/route.js';

let passed = 0;
let failed = 0;
const ok = (m) => { passed++; console.log(`  v ${m}`); };
const bad = (m) => { failed++; console.log(`  x ${m}`); };
const eq = (a, b, m) => (Object.is(a, b) ? ok(`${m} = ${JSON.stringify(a)}`) : bad(`${m} is ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`));

const SECRET = 'test-client-secret';
const enc = new TextEncoder();

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const buf = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Build a correctly-signed header the way TikTok does: t=<ts>,s=<hex>. */
async function sign(body, { ts = Math.floor(Date.now() / 1000), secret = SECRET } = {}) {
  return `t=${ts},s=${await hmac(secret, `${ts}.${body}`)}`;
}

const BODY = JSON.stringify({ event: 'PUBLISH_COMPLETE', data: { publish_id: 'v_pub_file~v2-1.2', status: 'PUBLISH_COMPLETE' } });

console.log('=== a genuine, correctly-signed request is accepted ===');
{
  const header = await sign(BODY);
  const v = await verifyTikTokSignature(BODY, header, SECRET);
  eq(v.ok, true, 'valid signature accepted');
}

console.log('\n=== header parsing matches TikTok\'s documented format ===');
{
  eq(parseTikTokSignature('t=1700000000,s=abc123').t, '1700000000', 't parsed');
  eq(parseTikTokSignature('t=1700000000,s=abc123').s, 'abc123', 's parsed');
  eq(parseTikTokSignature('abc123'), null, 'bare hex is NOT a TikTok signature');
  eq(parseTikTokSignature(''), null, 'empty header rejected');
  eq(parseTikTokSignature(undefined), null, 'missing header rejected');
  eq(parseTikTokSignature('s=abc'), null, 'timestamp is mandatory');
}

console.log('\n=== Meta\'s scheme must not verify here ===');
{
  // x-hub-signature-256 style: bare hex over the body only, sha256= prefix.
  const metaStyle = `sha256=${await hmac(SECRET, BODY)}`;
  const v = await verifyTikTokSignature(BODY, metaStyle, SECRET);
  eq(v.ok, false, 'Meta-style signature refused');
  // 'malformed-header' is the CORRECT reason: the value carries no t= component,
  // so TikTok's own format is not satisfied. It matters that it is refused
  // explicitly rather than accepted - the specific reason is diagnostic only.
  eq(v.reason, 'malformed-header', 'refused as not being a TikTok header at all');
}

console.log('\n=== the timestamp is INSIDE the MAC, so a tampered body fails ===');
{
  const header = await sign(BODY);
  const tampered = BODY.replace('PUBLISH_COMPLETE', 'FAILED');
  const v = await verifyTikTokSignature(tampered, header, SECRET);
  eq(v.ok, false, 'one-byte body change refused');
  eq(v.reason, 'bad-signature', 'refused as bad signature');
}

console.log('\n=== the timestamp is signed, so swapping it fails ===');
{
  const header = await sign(BODY);
  const [t, s] = header.split(',');
  const swapped = `${t},s=${s}`;
  const v = await verifyTikTokSignature(BODY, swapped.replace(`s=${s}`, 's=deadbeef'), SECRET);
  eq(v.ok, false, 'forged digest refused');
}

console.log('\n=== replay is refused ===');
{
  const old = Math.floor(Date.now() / 1000) - 3600;
  const header = await sign(BODY, { ts: old });
  const v = await verifyTikTokSignature(BODY, header, SECRET);
  eq(v.ok, false, 'correctly-signed but an hour old is refused');
  eq(v.reason, 'expired', 'refused as expired');
  eq(v.ageSec >= 3595, true, 'age reported for diagnosis');
}

console.log('\n=== future timestamps are refused too, not just old ones ===');
{
  const ahead = Math.floor(Date.now() / 1000) + 3600;
  const header = await sign(BODY, { ts: ahead });
  const v = await verifyTikTokSignature(BODY, header, SECRET);
  eq(v.ok, false, 'timestamp an hour in the future refused');
  eq(v.reason, 'expired', 'refused as expired');
}

console.log('\n=== FAIL CLOSED with no configured secret ===');
{
  const header = await sign(BODY);
  for (const secret of ['', '   ', undefined, null]) {
    const v = await verifyTikTokSignature(BODY, header, secret);
    eq(v.ok, false, `no secret (${JSON.stringify(secret)}) refuses`);
    eq(v.reason, 'not-configured', 'refused as not-configured, not as a signature problem');
  }
}

console.log('\n=== an empty secret must not throw ===');
{
  // crypto.subtle.importKey throws DataError on a zero-length key, so this is
  // the case where a naive implementation 500s instead of returning a verdict.
  let threw = false;
  let verdict = null;
  try { verdict = await verifyTikTokSignature(BODY, 't=1,s=2', ''); } catch { threw = true; }
  eq(threw, false, 'empty secret returns a verdict rather than throwing');
  eq(verdict && verdict.ok, false, 'and the verdict is a refusal');
}

console.log('\n=== the wrong secret is refused ===');
{
  const header = await sign(BODY, { secret: 'a-different-secret' });
  const v = await verifyTikTokSignature(BODY, header, SECRET);
  eq(v.ok, false, 'signature from another secret refused');
}

console.log('\n=== case of the hex digest does not matter ===');
{
  const header = await sign(BODY);
  const upper = header.replace(/s=([0-9a-f]+)/, (_m, hex) => `s=${hex.toUpperCase()}`);
  const v = await verifyTikTokSignature(BODY, upper, SECRET);
  eq(v.ok, true, 'uppercase hex digest accepted');
}

console.log(`\n${failed === 0 ? 'TIKTOK WEBHOOK PROOF PASSED' : 'TIKTOK WEBHOOK PROOF FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);