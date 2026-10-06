/**
 * Proves X cannot publish, while every other lane still can.
 *
 * CEO decision 2026-10-06: X is kept for lead generation and removed from
 * publishing, because X bills every post and a link post costs $0.200.
 *
 * This asserts the actual publishing function returns a refusal for 'x' and a
 * normal attempt for the others - not that a flag was set. A gate nobody calls
 * is exactly the failure mode this repo keeps getting caught by.
 */
import { publishPost } from '../src/lib/publisher.js';
import { isPublishingEnabled, publishingBlockedReason } from '../src/lib/platformAvailability.js';

/*
 * The quality gate runs BEFORE the per-platform loop and refuses everything,
 * which would mask the thing being tested here. It is switched off for this run
 * ONLY, via the documented CONFIG.qualityGate flag, so the platform gate is
 * exercised in isolation. It is not disabled anywhere in the product.
 */
process.env.QUALITY_GATE = '0';

const message = 'verification probe - this must never reach a live platform';

// Pure gate assertions first - no credentials, no network, fully deterministic.
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failures++;
};

check(isPublishingEnabled('x') === false, 'isPublishingEnabled("x") is false');
check(isPublishingEnabled('facebook-page') === true, 'isPublishingEnabled("facebook-page") is true');
check(isPublishingEnabled('instagram') === true, 'isPublishingEnabled("instagram") is true');
check(isPublishingEnabled('tiktok') === true, 'isPublishingEnabled("tiktok") is true');
check(isPublishingEnabled('threads') === true, 'isPublishingEnabled("threads") is true');
check(isPublishingEnabled('') === true, 'isPublishingEnabled("") does not block everything');
check(/lead generation/i.test(publishingBlockedReason('x')), 'blockedReason("x") names the reason (lead generation)');
check(publishingBlockedReason('facebook-page') === '', 'blockedReason("facebook-page") is empty');

// Now the real function, to prove the gate is actually WIRED IN and not merely
// exported. A gate nobody calls is the recurring failure in this repo.
const results = await publishPost({ message, platforms: ['x', 'facebook-page', 'instagram'] });
const byId = Object.fromEntries(results.map((r) => [r.platform, r]));
console.log('');
console.log('results:', results.map((r) => `${r.platform}:${r.ok ? 'ok' : 'refused'}`).join(', '));
console.log('');

const x = byId.x;
check(!!x, 'an x result was returned');
check(x && x.ok === false, 'x publishing is REFUSED');
check(x && x.platformDisabled === true, 'x refusal is flagged platformDisabled, not a provider error');
check(
  x && /lead generation/i.test(x.error || ''),
  `x refusal explains WHY — got: ${JSON.stringify((x.error || '').slice(0, 90))}`,
);
check(x && !/\b4\d\d\b|\b5\d\d\b/.test(x.error || ''), 'x refusal is not an HTTP/provider error');

for (const id of ['facebook-page', 'instagram']) {
  const r = byId[id];
  check(!!r, `${id} still returned a result`);
  check(
    r && !/switched off|lead generation/i.test(r.error || ''),
    `${id} was NOT caught by the X publishing gate (error: ${JSON.stringify((r.error || 'none').slice(0, 70))})`,
  );
}

console.log('');
console.log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} FAILURE(S)`);
process.exit(failures ? 1 : 0);