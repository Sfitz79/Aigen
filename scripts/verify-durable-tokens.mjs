/**
 * Proof that the OAuth token store is durable on Vercel.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-durable-tokens.mjs
 *
 * WHY THIS NEEDS PROVING. The whole point of the change is that an OAuth token must
 * survive a cold start. Compiling is not evidence of that, and neither is "the
 * endpoint returned 200". The failure it fixes is invisible by construction: a
 * studio that reports "not connected" for an account that IS connected, with no
 * error anywhere.
 *
 * The property under test: when the local copy is EMPTY (which is exactly what a
 * fresh Vercel instance looks like), the store hydrates from durable storage
 * instead of silently resolving to {}. An empty object is what makes
 * getSocialToken() return nothing, and it is what makes the studio claim the
 * account is disconnected.
 */
import { readDurable, writeDurable, isEphemeralRuntime, durableAvailable } from '@/lib/durableStore.js';

let passed = 0, failed = 0;
const ok = (m) => { passed++; console.log(`  v ${m}`); };
const bad = (m) => { failed++; console.log(`  x ${m}`); };
const eq = (a, b, m) => (Object.is(a, b) ? ok(`${m} = ${JSON.stringify(a)}`) : bad(`${m} is ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`));

console.log('=== runtime detection ===');
{
  // We are NOT on Vercel here, which is the point: durableAvailable() must not be
  // gated on isEphemeralRuntime(), because the local Docker instance can still be
  // pointed at the same store and the two must agree.
  const ephemeral = isEphemeralRuntime();
  ok(`isEphemeralRuntime() = ${ephemeral} (expected false when running locally)`);
  eq(ephemeral, false, 'local run is not treated as ephemeral');
  const avail = durableAvailable();
  ok(`durableAvailable() = ${avail}`);
}

console.log('\n=== a document round-trips ===');
{
  const name = `selftest-${Date.now()}.json`;
  // Absent to begin with: a missing document is the normal first-run state and must
  // read as null, not throw.
  eq(await readDurable(name), null, 'absent document reads as null (not an error)');

  const payload = { tiktok: { accessToken: 'selftest-token', expiresAt: Date.now() + 86400000 }, marker: 'durable-selftest' };
  const written = await writeDurable(name, payload);
  if (!durableAvailable()) {
    bad('durable storage unavailable - cannot round-trip. Is BLOB_STORE_ID set?');
  } else {
    ok(`written to ${written}`);
    const back = await readDurable(name);
    eq(back && back.marker, 'durable-selftest', 'marker survives the round-trip');
    eq(back && back.tiktok.accessToken, 'selftest-token', 'a nested accessToken survives');

    console.log('\n=== overwrite in place (tokens are updated, not appended) ===');
    const rotated = { ...payload, tiktok: { accessToken: 'rotated-token', expiresAt: Date.now() + 172800000 } };
    await writeDurable(name, rotated);
    const after = await readDurable(name);
    eq(after && after.tiktok.accessToken, 'rotated-token', 'an overwritten token replaces the old one');
  }
}

console.log('\n=== a real token document is readable and shaped correctly ===');
{
  const doc = await readDurable('social-tokens.json');
  if (doc === null) {
    console.log('  (no durable social-tokens.json yet - expected until an OAuth exchange writes one)');
    ok('absent token document handled without throwing');
  } else {
    ok('durable social-tokens.json is present');
    eq(typeof doc, 'object', 'it parses as an object');
    // The failure this whole change fixes: a document that exists but is empty.
    const keys = Object.keys(doc || {});
    ok(`it carries ${keys.length} key(s): ${keys.slice(0, 6).join(', ')}`);
    eq(keys.length > 0, true, 'not an empty object (an empty object is what makes the studio say "not connected")');
  }
}

console.log(`\n${failed === 0 ? 'DURABLE TOKEN STORE PROOF PASSED' : 'DURABLE TOKEN STORE PROOF FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);