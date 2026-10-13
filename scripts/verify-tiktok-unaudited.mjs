/**
 * Proof that the UNAUDITED TikTok tier is handled correctly.
 *
 * Companion to scripts/verify-tiktok-ux.mjs, which already proves the publish SCREEN meets
 * the Content Sharing Guidelines. This one covers the thing that actually stops us posting:
 * the platform restrictions an unaudited client lives under (Boss decision 2026-10-13, "use
 * the unaudited tier").
 *
 * WHY THIS EXISTS
 * ---------------
 * Every real init failure so far arrived as "Invalid media_type or post_mode". That string
 * is not one of TikTok's documented error codes - it is the *message* of a generic 400
 * invalid_param, so it names two fields that the init body does not even carry for our
 * payload. An operator reading it has no move except "try again". TikTok publishes the real
 * cause in error.code, so these assertions pin the mapping from that code to an instruction
 * an operator can act on.
 *
 * Two documented codes are EXPECTED for us, not exceptional, and are permanent until an
 * audit is passed:
 *   unaudited_client_can_only_post_to_private_accounts
 *   url_ownership_unverified
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-tiktok-unaudited.mjs
 */
import assert from 'node:assert/strict';

import {
  explainTikTokInitFailure,
  canUsePullFromUrl,
  normaliseCreatorInfo,
  buildTikTokPayload,
  PRIVATE_PRIVACY,
} from '@/lib/tiktokPublishRules.js';

let pass = 0;
let fail = 0;

function check(label, fn) {
  try {
    fn();
    pass += 1;
    console.log(`  PASS  ${label}`);
  } catch (e) {
    fail += 1;
    console.log(`  FAIL  ${label}`);
    console.log(`        ${e.message}`);
  }
}

console.log('\nUN-AUDITED TIER: documented init error codes must be actionable\n');

check('unaudited_client_can_only_post_to_private_accounts tells the operator to fix the ACCOUNT', () => {
  const r = explainTikTokInitFailure({
    code: 'unaudited_client_can_only_post_to_private_accounts',
    message: '',
    status: 403,
  });
  assert.equal(r.permanent, true);
  // The whole value: it must name the account privacy setting, because that is the only
  // thing that clears this and no code change can.
  assert.match(r.guidance, /private account/i);
  assert.match(r.guidance, /Account Privacy/i);
});

check('url_ownership_unverified is permanent and points at file upload', () => {
  const r = explainTikTokInitFailure({ code: 'url_ownership_unverified', message: '', status: 400 });
  assert.equal(r.permanent, true);
  assert.match(r.guidance, /file upload/i);
});

check('the misleading invalid_param message is NOT passed off as a field-level cause', () => {
  const r = explainTikTokInitFailure({
    code: 'invalid_param',
    message: 'Invalid media_type or post_mode',
    status: 400,
  });
  // The raw text is preserved for the log...
  assert.equal(r.raw, 'Invalid media_type or post_mode');
  // ...but the guidance must not send anyone to fix media_type, which our payload has no
  // bearing on. This is the specific trap that cost us time.
  assert.doesNotMatch(r.guidance, /media_type/);
  assert.match(r.guidance, /did not say which field/i);
});

check('an expired token is reported as retryable and reconnectable', () => {
  const r = explainTikTokInitFailure({ code: 'access_token_invalid', message: '', status: 401 });
  assert.equal(r.permanent, false);
  assert.match(r.guidance, /reconnect/i);
});

check('a missing scope is reported as retryable and reconnectable', () => {
  const r = explainTikTokInitFailure({ code: 'scope_not_authorized', message: '', status: 401 });
  assert.equal(r.permanent, false);
  assert.match(r.guidance, /permission/i);
});

check('daily caps are reported as a WAIT rather than an immediate retry', () => {
  // Two different things, deliberately not conflated:
  //  reached_active_user_cap is permanent - it is the unaudited 5-users-per-24h cap and
  //  only an audit raises it, so retrying is pointless.
  const userCap = explainTikTokInitFailure({ code: 'reached_active_user_cap', message: '', status: 403 });
  assert.equal(userCap.permanent, true);
  assert.match(userCap.guidance, /tomorrow/i);

  //  spam_risk_too_many_posts is the account's own daily cap. It is NOT permanent,
  //  because it clears on its own - so this must read as "wait", not "retry now".
  const postCap = explainTikTokInitFailure({ code: 'spam_risk_too_many_posts', message: '', status: 403 });
  assert.equal(postCap.permanent, false);
  assert.match(postCap.guidance, /wait/i);
});

check('an UNKNOWN error admits it is unknown instead of inventing a cause', () => {
  const r = explainTikTokInitFailure({ code: 'brand_new_code_2027', message: '??', status: 500 });
  assert.match(r.guidance, /unrecognised/i);
  assert.equal(r.raw, '??');
});

check('a response with no code reports its status honestly', () => {
  const r = explainTikTokInitFailure({ status: 503 });
  assert.match(r.guidance, /503/);
  assert.match(r.guidance, /raw response/i);
});

console.log('\nUN-AUDITED TIER: URL pulls are refused until the domain is verified\n');

check('PULL_FROM_URL is refused, because our URL domain is not verified with TikTok', () => {
  // A URL pull would be a CERTAIN rejection (url_ownership_unverified), not a slower option.
  assert.equal(canUsePullFromUrl(), false);
});

console.log('\nUN-AUDITED TIER: the payload stays private and makes no false claims\n');

const creator = normaliseCreatorInfo({
  data: {
    creator_nickname: 'PCTechGuy',
    privacy_level_options: [PRIVATE_PRIVACY],
    comment_disabled: false,
    duet_disabled: false,
    stitch_disabled: false,
    max_video_post_duration_sec: 600,
  },
});

check('posts go out SELF_ONLY', () => {
  const p = buildTikTokPayload(
    { videoPath: 'C:/x.mp4', caption: 'hello', privacy: PRIVATE_PRIVACY, consentGiven: true },
    creator
  );
  assert.equal(p.privacyLevel, 'SELF_ONLY');
});

check('no AIGC claim is sent unless the creator explicitly made one', () => {
  const p = buildTikTokPayload(
    { videoPath: 'C:/x.mp4', caption: 'hello', privacy: PRIVATE_PRIVACY, consentGiven: true },
    creator
  );
  assert.equal('isAigc' in p, false);
});

check('interactions the creator disabled upstream stay disabled (fail closed)', () => {
  const locked = normaliseCreatorInfo({
    data: {
      privacy_level_options: [PRIVATE_PRIVACY],
      comment_disabled: true,
      duet_disabled: false,
      stitch_disabled: true,
    },
  });
  const p = buildTikTokPayload(
    {
      videoPath: 'C:/x.mp4',
      caption: 'hello',
      privacy: PRIVATE_PRIVACY,
      consentGiven: true,
      allowComment: true,
      allowDuet: true,
      allowStitch: true,
    },
    locked
  );
  // The UI already greys these out; the payload must agree even if the form state says otherwise.
  assert.equal(p.disableComment, true);
  assert.equal(p.disableStitch, true);
  assert.equal(p.disableDuet, false);
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
