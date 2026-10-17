/*
 * PCTG OPTIMIZER DELIVERY ASSERTION (unauthenticated, live).
 *
 * WHY THIS EXISTS (2026-10-16 incident):
 * pctgopt.pctechguyonline.com/download answered 302 to a correct-looking GitHub
 * "latest release asset" URL and every dashboard read green, while a paying
 * customer followed the link to a 404. The Sfitz79/pctg-system-optimizer repo had
 * been flipped to private, so the release assets stopped existing for anyone
 * without a GitHub login. It went unnoticed for five days because nothing ever
 * followed the redirect. This assertion follows it.
 *
 * Rules this obeys:
 *  - Unauthenticated on purpose. A logged-in probe hides exactly the failure that
 *    happened (private repo still serves your own token, so the check would pass).
 *  - Asserts the BYTE COUNT against the real GitHub API size, not just a 200. A
 *    200 that serves an HTML error page would otherwise count as delivery.
 *  - Range-probes (bytes 0-0) by default so it is cheap; --full streams the whole
 *    artifact and counts real bytes when you want the belt-and-braces pass.
 *  - Fails closed with the probable CAUSE named, because "404" alone cost five days.
 *
 * Run:  npm run verify:optimizer-delivery
 *       node scripts/verify-optimizer-delivery.mjs --full
 */

const OWNER = 'Sfitz79';
const REPO = 'pctg-system-optimizer';
const SHOP = process.env.PCTG_SHOP_URL || 'https://pctgopt.pctechguyonline.com';
// MEASURED 2026-10-17: pinning the expected sizes to a FIXED tag made this guard
// fail the moment a legitimate release shipped - it fired on v1.4.0 with "served
// 115590162 bytes, expected 115564467", which is the guard working as written and
// also a false alarm, because the storefront always serves the LATEST release. The
// expected size now comes from the latest release, so a real swap still fails
// (wrong host, wrong size, missing asset, error page) but a normal release does
// not need a code edit. Set PCTG_RELEASE_TAG to pin to a specific tag on purpose.
const PINNED_TAG = process.env.PCTG_RELEASE_TAG || '';
const FULL = process.argv.includes('--full');

const problems = [];
const notes = [];

function fail(message) {
  problems.push(message);
}

// Test-only override, used to prove the size assertion actually fires. The real
// expected size always comes from the GitHub API; this exists because an
// assertion nobody has seen fail is not an assertion.
const OVERRIDE = {
  'PCTG-Optimizer-Setup.exe': Number(process.env.PCTG_EXPECT_INSTALLER_BYTES) || null,
  'pctg-optimizer-portable.zip': Number(process.env.PCTG_EXPECT_PORTABLE_BYTES) || null,
};

async function sizeFromGitHubApi(assetName) {
  const url = PINNED_TAG
    ? `https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/${PINNED_TAG}`
    : `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'pctg-delivery-assertion',
      ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    },
  });
  if (!res.ok) {
    notes.push(`GitHub API ${res.status} for ${url} - could not confirm the expected size.`);
    return null;
  }
  const release = await res.json();
  const tag = release.tag_name || PINNED_TAG || 'latest';
  const asset = (release.assets || []).find((a) => a.name === assetName);
  if (!asset) {
    fail(`GitHub release ${tag} has no asset named ${assetName}.`);
    return null;
  }
  const override = OVERRIDE[assetName];
  if (override) notes.push(`${assetName}: expecting ${override} bytes on purpose (test override), real size is ${asset.size}.`);
  return override || asset.size;
}

async function assertDelivers(label, url, expectedSize) {
  let res;
  try {
    res = await fetch(url, {
      redirect: 'follow',
      headers: FULL ? {} : { Range: 'bytes=0-0' },
    });
  } catch (error) {
    fail(`${label}: could not be reached at all (${error?.message || error}).`);
    return;
  }

  const finalUrl = res.url || url;
  const finalHost = new URL(finalUrl).host;

  if (res.status === 404) {
    fail(
      `${label}: HTTP 404. The most likely cause is the ${OWNER}/${REPO} repository being PRIVATE - a private repo 404s its release assets for every unauthenticated caller while any logged-in check still passes. Fix: gh api -X PATCH repos/${OWNER}/${REPO} -f private=false`
    );
    return;
  }
  if (![200, 206].includes(res.status)) {
    fail(`${label}: HTTP ${res.status} (expected 200/206). Final URL ${finalUrl}`);
    return;
  }
  if (!/release-assets\.githubusercontent\.com$/.test(finalHost)) {
    fail(`${label}: chain ended on ${finalHost}, not the GitHub release-asset CDN. Redirect is not landing on the real binary.`);
    return;
  }

  let actualSize = null;
  if (res.status === 206) {
    const contentRange = res.headers.get('content-range') || '';
    const total = Number(contentRange.split('/')[1]);
    if (Number.isFinite(total) && total > 0) actualSize = total;
  } else {
    const len = Number(res.headers.get('content-length'));
    if (Number.isFinite(len) && len > 0) actualSize = len;
    if (FULL && typeof res.arrayBuffer === 'function') {
      const body = await res.arrayBuffer();
      actualSize = body.byteLength;
    }
  }

  if (expectedSize != null) {
    if (actualSize == null) {
      fail(`${label}: served ${res.status} but the response carried no size, so delivery cannot be proven.`);
      return;
    }
    if (actualSize !== expectedSize) {
      fail(`${label}: served ${actualSize} bytes, expected ${expectedSize}. This is the wrong artifact, not the product.`);
      return;
    }
  }
  if (actualSize != null && actualSize < 1_000_000) {
    fail(`${label}: only ${actualSize} bytes came back. That is an error page or an auth wall, not a ${label.includes('portable') ? 'zip' : 'installer'}.`);
    return;
  }

  const disposition = res.headers.get('content-disposition') || '';
  console.log(
    `  OK  ${label.padEnd(10)} ${res.status} ${actualSize ?? '?'} bytes -> ${finalHost}${
      disposition ? ` (${disposition.split('filename=')[1] || 'attachment'})` : ''
    }`
  );
  return true;
}

console.log(`PCTG OPTIMIZER DELIVERY ASSERTION (unauthenticated, ${FULL ? 'full stream' : 'range probe'})`);
console.log(`Shop: ${SHOP}`);

const setupSize = await sizeFromGitHubApi('PCTG-Optimizer-Setup.exe');
const portableSize = await sizeFromGitHubApi('pctg-optimizer-portable.zip');
console.log(
  `GitHub ${PINNED_TAG ? `release ${PINNED_TAG}` : 'LATEST release'}: installer ${setupSize ?? '?'} bytes, portable ${portableSize ?? '?'} bytes${
    process.env.GITHUB_TOKEN ? ' (authenticated)' : ' (public API)'
  }`
);

console.log('\nStorefront download button:');
await assertDelivers('installer', `${SHOP}/download`, setupSize);

console.log('\nStorefront portable route (what the buyer who declines the installer gets):');
await assertDelivers('portable', `${SHOP}/portable`, portableSize);

for (const note of notes) console.log(`  NOTE ${note}`);

if (problems.length) {
  console.error('\nFAIL optimizer delivery:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log('\nPASS a customer with no GitHub login can reach both binaries at their real size.');