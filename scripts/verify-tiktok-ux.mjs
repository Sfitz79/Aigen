/**
 * Proof that the TikTok publish screen satisfies the Content Sharing Guidelines
 * (https://developers.tiktok.com/doc/content-sharing-guidelines, last updated
 * 4 Aug 2026) that a screencast audit will actually check.
 *
 * WHY A SCRIPT AND NOT A READ-THROUGH. This project has already recorded a
 * "passing local check" while the shipped UI failed 10 of 12 audit items, because
 * the check asserted the wrong thing. Every rule below is exercised through the
 * REAL module the panel imports (@/lib/tiktokPublishRules) — not a transcription
 * of it — and the panel is then grepped to confirm it actually calls those
 * functions, because a correct rule that nothing uses is the same failure in a
 * new costume.
 *
 * Each assertion states the guideline item it defends.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-tiktok-ux.mjs
 */
import { readFileSync } from 'node:fs';

import {
  initialTikTokForm, normaliseCreatorInfo, creatorInfoFailure, privacyOptions,
  resolvePrivacy, declarationFor, declarationText, commercialLabel,
  validateTikTokForm, buildTikTokPayload, interactionOptions, privacyLabel, aigcDisclosure,
  COMMERCIAL_HOVER_HINT, BRANDED_PRIVATE_HINT, PROCESSING_NOTICE,
  MUSIC_CONFIRMATION_URL, BRANDED_CONTENT_POLICY_URL, PRIVATE_PRIVACY,
} from '@/lib/tiktokPublishRules.js';

let failures = 0;
const ok = (m) => console.log(`  v ${m}`);
const bad = (m) => { failures++; console.log(`  x ${m}`); };
const eq = (actual, expected, what) => (Object.is(actual, expected) ? ok(`${what} = ${JSON.stringify(actual)}`) : bad(`${what} is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`));
const has = (haystack, needle, what) => (String(haystack).includes(needle) ? ok(`${what}`) : bad(`${what} — missing ${JSON.stringify(needle)} in ${JSON.stringify(String(haystack).slice(0, 200))}`));
const lacks = (haystack, needle, what) => (!String(haystack).includes(needle) ? ok(`${what}`) : bad(`${what} — unexpectedly contains ${JSON.stringify(needle)}`));

// The documented response shape, pasted from TikTok's own "Query Creator Info"
// doc. If this drifts from reality the gate above it is proving nothing.
const TIKTOK_CREATOR_INFO = {
  data: {
    creator_avatar_url: 'https://lf16-tt4d.tiktokcdn.com/obj/tiktok-open-platform/8d5740ac3844be417beeacd0df75aef1',
    creator_username: 'tiktok',
    creator_nickname: 'TikTok Official',
    privacy_level_options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
    comment_disabled: false,
    duet_disabled: false,
    stitch_disabled: true,
    max_video_post_duration_sec: 300,
  },
  error: { code: 'ok', message: '', log_id: '202210112248442CB9319E1FB30C1073F3' },
};

const creator = normaliseCreatorInfo(TIKTOK_CREATOR_INFO);

// A form that passes every gate, used as the baseline each assertion mutates.
const readyForm = (over = {}) => ({ ...initialTikTokForm(), videoPath: 'public/generated/advert-1.mp4', privacy: 'PUBLIC_TO_EVERYONE', consentGiven: true, ...over });

console.log('=== creator info is read from the real response shape (guideline 1a) ===\n');
eq(creator.nickname, 'TikTok Official', 'nickname');
eq(creator.username, 'tiktok', 'username');
eq(creator.privacyLevelOptions.length, 3, 'privacy_level_options count');
eq(creator.maxVideoPostDurationSec, 300, 'max_video_post_duration_sec');
eq(creator.stitchDisabled, true, 'stitch_disabled (creator has it off)');
eq(creator.commentDisabled, false, 'comment_disabled (creator has it on)');
eq(creator.duetDisabled, false, 'duet_disabled (creator has it on)');
has(creator.avatarUrl, 'tiktokcdn.com', 'avatar url carried through');
// Guideline 1b: a quota refusal must halt publishing, an auth failure must not
// pretend to be one.
eq(creator.canPost, true, 'canPost when the account is allowed to post');
eq(creatorInfoFailure('reach limit (2190010)', 500).quotaExceeded, true, 'quota error recognised');
eq(creatorInfoFailure('reach limit (2190010)', 500).canPost, false, 'quota error blocks posting');
eq(creatorInfoFailure('TikTok access token is not configured.', 401).unauthenticated, true, 'auth failure recognised as auth, not quota');

console.log('\n=== privacy has NO default and only offers what TikTok offers (guideline 2b) ===\n');
eq(initialTikTokForm().privacy, '', 'initial privacy value (empty = no default)');
const priv = privacyOptions(creator, false).options;
eq(priv.length, 3, 'option count');
eq(priv.map((o) => o.value).join(','), 'PUBLIC_TO_EVERYONE,MUTUAL_FOLLOW_FRIENDS,SELF_ONLY', 'option values come from privacy_level_options');
eq(privacyLabel('SELF_ONLY'), 'Only me', 'SELF_ONLY label');
{
  // A level TikTok did not return must not be offered, and selecting one is
  // rejected rather than silently sent.
  const narrower = normaliseCreatorInfo({ data: { ...TIKTOK_CREATOR_INFO.data, privacy_level_options: ['FOLLOWER_OF_CREATOR', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'] } });
  lacks(privacyOptions(narrower, false).options.map((o) => o.value).join(','), 'PUBLIC_TO_EVERYONE', 'private account does not get a public option');
  const bad = validateTikTokForm(readyForm({ privacy: 'PUBLIC_TO_EVERYONE' }), narrower);
  eq(bad.ok, false, 'a level the account does not offer is rejected');
}

console.log('\n=== interactions: none checked, creator-disabled ones greyed out (guideline 2c) ===\n');
{
  const fresh = initialTikTokForm();
  eq(fresh.allowComment, false, 'comment starts unchecked');
  eq(fresh.allowDuet, false, 'duet starts unchecked');
  eq(fresh.allowStitch, false, 'stitch starts unchecked');
  const opts = interactionOptions(creator);
  eq(opts.find((o) => o.key === 'allowStitch').creatorBlocked, true, 'stitch greyed out (creator disabled it)');
  eq(opts.find((o) => o.key === 'allowComment').creatorBlocked, false, 'comment still selectable');
  eq(opts.find((o) => o.key === 'allowStitch').reason.length > 10, true, 'greyed-out row explains itself');
  // The UI cannot even express "allow stitch" here, but the payload forces it
  // closed anyway — fail-closed beats trusting a checkbox.
  const sneaky = buildTikTokPayload({ ...readyForm(), allowStitch: true }, creator);
  eq(sneaky.disableStitch, true, 'a creator-blocked interaction is forced closed in the payload');
  eq(buildTikTokPayload(readyForm({ allowComment: true }), creator).disableComment, false, 'an allowed interaction is still passed through');
}

console.log('\n=== video duration is checked against max_video_post_duration_sec (guideline 1c) ===\n');
{
  eq(validateTikTokForm(readyForm({ videoDurationSec: 30 }), creator).ok, true, 'a 30s clip passes a 300s limit');
  eq(validateTikTokForm(readyForm({ videoDurationSec: 301 }), creator).ok, false, 'a 301s clip is blocked');
  has(validateTikTokForm(readyForm({ videoDurationSec: 900 }), creator).errors.join(' '), 'can post up to 300s', 'the over-length message quotes the real limit');
  eq(validateTikTokForm(readyForm({ videoDurationSec: 300 }), creator).ok, true, 'exactly at the limit is allowed');
}

console.log('\n=== commercial disclosure: OFF by default, selection required (guideline 3a) ===\n');
{
  const fresh = initialTikTokForm();
  eq(fresh.commercialEnabled, false, 'commercial toggle starts OFF');
  eq(fresh.yourBrand, false, 'your brand starts unchecked');
  eq(fresh.branded, false, 'branded starts unchecked');
  eq(validateTikTokForm(readyForm(), creator).ok, true, 'a fully valid non-commercial post passes');

  const onNothing = validateTikTokForm(readyForm({ commercialEnabled: true }), creator);
  eq(onNothing.ok, false, 'commercial ON with nothing selected blocks publishing');
  has(onNothing.errors.join(' '), COMMERCIAL_HOVER_HINT, 'the block quotes the required hover text');

  eq(validateTikTokForm(readyForm({ commercialEnabled: true, yourBrand: true }), creator).ok, true, 'commercial ON with your brand passes');
  eq(validateTikTokForm(readyForm({ commercialEnabled: true, branded: true }), creator).ok, true, 'commercial ON with branded passes');
  eq(validateTikTokForm(readyForm({ commercialEnabled: true, yourBrand: true, branded: true }), creator).ok, true, 'commercial ON with both passes');

  eq(commercialLabel({ yourBrand: true, branded: false }), "Your photo/video will be labeled as 'Promotional content'", 'your brand label');
  eq(commercialLabel({ yourBrand: false, branded: true }), "Your photo/video will be labeled as 'Paid partnership'", 'branded label');
  eq(commercialLabel({ yourBrand: true, branded: true }), "Your photo/video will be labeled as 'Paid partnership'", 'both selected -> paid partnership wins');
  eq(commercialLabel({ yourBrand: false, branded: false }), '', 'no commercial selection -> no label');

  const p = buildTikTokPayload(readyForm({ commercialEnabled: true, yourBrand: true, branded: true }), creator);
  eq(p.brandContentToggle, true, 'payload brand_content_toggle (branded)');
  eq(p.brandOrganicToggle, true, 'payload brand_organic_toggle (your brand)');
  const p2 = buildTikTokPayload(readyForm(), creator);
  eq(p2.brandContentToggle, false, 'non-commercial post sends brand_content_toggle false');
  eq(p2.brandOrganicToggle, false, 'non-commercial post sends brand_organic_toggle false');
}

console.log('\n=== branded content cannot be private (guideline 3b) ===\n');
{
  const brandedOpts = privacyOptions(creator, true).options;
  const onlyMe = brandedOpts.find((o) => o.value === PRIVATE_PRIVACY);
  eq(onlyMe.disabled, true, 'SELF_ONLY is disabled while branded is selected');
  eq(onlyMe.disabledReason, BRANDED_PRIVATE_HINT, 'with the required tooltip text');
  eq(brandedOpts.find((o) => o.value === 'PUBLIC_TO_EVERYONE').disabled, false, 'public stays selectable');

  // The alternative path TikTok allows: auto-switch and tell the user.
  const resolved = resolvePrivacy(PRIVATE_PRIVACY, creator, true);
  eq(resolved.value, 'PUBLIC_TO_EVERYONE', 'only-me auto-switches to the widest level when branded is ticked');
  eq(resolved.switched, true, 'the switch is reported so the UI can explain it');
  eq(resolved.reason, BRANDED_PRIVATE_HINT, 'the switch is explained');
  eq(resolvePrivacy('MUTUAL_FOLLOW_FRIENDS', creator, true).value, 'MUTUAL_FOLLOW_FRIENDS', 'friends is left alone (branded allows friends)');
  eq(resolvePrivacy(PRIVATE_PRIVACY, creator, false).value, PRIVATE_PRIVACY, 'only-me is fine without branded content');

  // Belt and braces. The gate resolves privacy BEFORE it decides, so a form
  // that still claims only-me is corrected to public rather than rejected —
  // which is the "or automatically switched to public, informing the user" path
  // TikTok allows. What matters is that branded+private can never be SENT.
  const forged = validateTikTokForm(readyForm({ commercialEnabled: true, branded: true, privacy: PRIVATE_PRIVACY }), creator);
  eq(forged.ok, true, 'branded + only-me resolves to a valid public post instead of a dead end');
  eq(forged.privacy, 'PUBLIC_TO_EVERYONE', 'the effective privacy level is corrected to public');
  const forgedPayload = buildTikTokPayload(readyForm({ commercialEnabled: true, branded: true, privacy: PRIVATE_PRIVACY }), creator);
  eq(forgedPayload.privacyLevel, 'PUBLIC_TO_EVERYONE', 'and the payload never carries branded + SELF_ONLY');
  eq(forgedPayload.privacyLevel === PRIVATE_PRIVACY, false, 'branded + private is impossible to send');
}

console.log('\n=== the declaration before the publish button (guideline 2c note + 4) ===\n');
{
  const none = declarationFor({ commercialEnabled: false });
  eq(none.key, 'plain', 'no commercial selection -> plain declaration');
  eq(declarationText({ commercialEnabled: false }), `By posting, you agree to TikTok’s Music Usage Confirmation (${MUSIC_CONFIRMATION_URL})`, 'plain declaration text');
  eq(none.segments.filter((s) => s.href).length, 1, 'plain declaration links Music Usage Confirmation');

  eq(declarationText({ commercialEnabled: true, yourBrand: true }), `By posting, you agree to TikTok’s Music Usage Confirmation (${MUSIC_CONFIRMATION_URL})`, 'your-brand declaration is the same as plain');

  const br = declarationFor({ commercialEnabled: true, yourBrand: false, branded: true });
  eq(declarationText({ commercialEnabled: true, branded: true }), `By posting, you agree to TikTok’s Branded Content Policy (${BRANDED_CONTENT_POLICY_URL}) and Music Usage Confirmation (${MUSIC_CONFIRMATION_URL}).`, 'branded-only declaration');
  eq(br.segments.filter((s) => s.href).length, 2, 'branded declaration carries both links');

  const both = declarationFor({ commercialEnabled: true, yourBrand: true, branded: true });
  eq(declarationText({ commercialEnabled: true, yourBrand: true, branded: true }), `By posting, you agree to TikTok’s Branded Content Policy (${BRANDED_CONTENT_POLICY_URL}) and Music Usage Confirmation (${MUSIC_CONFIRMATION_URL}).`, 'both-selected declaration');
  eq(both.key, 'branded', 'both-selected uses the branded declaration');

  // The commercial labels themselves are audited wording.
  has(commercialLabel({ yourBrand: true }), 'Promotional content', 'your-brand labelling prompt');
  has(commercialLabel({ branded: true }), 'Paid partnership', 'branded labelling prompt');
  has(COMMERCIAL_HOVER_HINT, 'promotes yourself, a third party, or both', 'commercial hover text');
  eq(BRANDED_PRIVATE_HINT, 'Branded content visibility cannot be set to private', 'branded/private tooltip wording');
  eq(PROCESSING_NOTICE, 'After publishing it may take a few minutes to process and appear on your profile.', 'processing-delay notice (guideline 5d)');
}

console.log('\n=== consent: nothing uploads before the user says so (guideline 5c) ===\n');
{
  eq(initialTikTokForm().consentGiven, false, 'consent starts unchecked');
  eq(validateTikTokForm(readyForm({ consentGiven: false }), creator).ok, false, 'publishing is blocked without consent');
  has(validateTikTokForm(readyForm({ consentGiven: false }), creator).errors.join(' '), 'consent', 'and says consent is what is missing');

  // Every gate at once: this is what the handler must refuse.
  const nothingSet = validateTikTokForm(initialTikTokForm(), creator);
  eq(nothingSet.ok, false, 'a blank form is refused');
  console.log('      blank form blocks with: ' + nothingSet.errors.join(' | '));

  eq(validateTikTokForm(readyForm({ videoPath: '' }), creator).ok, false, 'no video is refused');
  eq(validateTikTokForm(readyForm({ privacy: '' }), creator).ok, false, 'no privacy choice is refused');
  eq(validateTikTokForm(readyForm(), { ...creator, canPost: false }).ok, false, 'can_post false is refused');
  has(validateTikTokForm(readyForm(), { ...creator, canPost: false }).errors.join(' '), 'Try again later', 'and asks the user to try later (guideline 1b)');
  eq(validateTikTokForm(readyForm(), null).ok, false, 'unknown creator state is refused, not assumed fine');
  eq(validateTikTokForm(readyForm(), null, { loadingCreator: true }).ok, false, 'still-loading creator state is refused');

  // And the one fully-valid combination still gets through, or the gate is
  // useless (brief constraint 4: never leave the button permanently dead).
  eq(validateTikTokForm(readyForm({ videoDurationSec: 42 }), creator).ok, true, 'a complete, consented, in-limit post passes');
}

console.log('\n=== the payload the panel sends ===\n');
{
  const openCreator = { ...creator, stitchDisabled: false };
  const p = buildTikTokPayload(readyForm({ allowComment: true, allowDuet: false, allowStitch: true, caption: 'New build walkthrough\n#pctechguy' }), openCreator);
  eq(p.id, 'tiktok', 'platform id');
  eq(p.disableComment, false, 'allow comment -> disable_comment false');
  eq(p.disableDuet, true, 'no duet -> disable_duet true');
  eq(p.disableStitch, false, 'allow stitch (creator allows it) -> disable_stitch false');
  eq(p.privacyLevel, 'PUBLIC_TO_EVERYONE', 'privacy level forwarded');
eq(p.title, 'New build walkthrough', 'title is the first caption line');

    // AIGC must make NO claim unless the creator explicitly asserts one. This
    // assertion previously pinned isAigc===true, i.e. it required the payload to
    // declare every video AI-generated - which is false for filmed build footage
    // and is exactly the mislabelling the AIGC policy exists to prevent.
    eq('isAigc' in p, false, 'no AIGC claim when the creator has not asserted one');
    const aigcForm = readyForm({ caption: 'AI render\n#pctechguy' });
    aigcForm.isAigc = true;
    eq(buildTikTokPayload(aigcForm, creator).isAigc, true, 'explicit AI-generated claim IS sent');
    eq(aigcDisclosure({ isAigc: true }).isAigc, true, 'disclosure reports the claim');
    eq(aigcDisclosure({}).reason, '', 'disclosure gives no reason when not claimed');
  const noneAllowed = buildTikTokPayload(readyForm(), creator);
  eq(noneAllowed.disableComment, true, 'unchecked comment -> disable_comment true (TikTok defaults closed)');
}

console.log('\n=== the panel actually calls these rules (a correct rule nothing uses is still a failure) ===\n');
{
  const src = readFileSync('src/components/studio/panels/SocialPanel.js', 'utf8');
  has(src, "from '@/lib/tiktokPublishRules'", 'panel imports the real rules module');
  for (const fn of ['validateTikTokForm', 'buildTikTokPayload', 'declarationFor', 'commercialLabel', 'privacyOptions', 'interactionOptions', 'resolvePrivacy']) {
    const calls = src.split(new RegExp(`\\b${fn}\\s*\\(`)).length - 1;
    (calls >= 1 ? ok(`panel calls ${fn}() at ${calls} site(s)`) : bad(`panel imports ${fn} but never calls it — the gate is not wired to the UI`));
  }
  // initialTikTokForm is passed by reference to useState, so it has no call parens.
  has(src, 'useState(initialTikTokForm)', 'the panel boots from initialTikTokForm (no privacy default, commercial off)');
  has(src, 'disabled={tt.status === \'running\' || !ttValidation.ok}', 'publish button is disabled by the validation verdict');
  has(src, "fetch('/api/social/tiktok/creator-info'", 'panel fetches creator info');
  has(src, 'if (!verdict.ok)', 'the publish handler re-checks the gates (disabled prop is not a guarantee)');
  has(src, '<video key={ttPreviewSrc} src={ttPreviewSrc}', 'a video preview is rendered before upload');
  has(src, 'onLoadedMetadata={readVideoDuration}', 'duration is read from the file metadata');
  has(src, 'onError={notePreviewError}', 'a preview that will not load is surfaced, not swallowed');
  has(src, '/api/social/tiktok/preview?path=', 'the preview streams the named server-side file');
  eq(validateTikTokForm(readyForm({ videoErrored: true }), creator).ok, false, 'a video that could not be opened blocks publishing');
  lacks(src, '<option value="SELF_ONLY">Self only (draft-style, private)</option>', 'the old hardcoded privacy default is gone');
  has(src, 'creator.nickname', 'the creator nickname is displayed');

  // The preview route is a file read behind auth, so its boundary is exercised
  // for real — against the exported resolver, not a copy of the rule.
  const { resolvePreviewFile } = await import('@/app/api/social/tiktok/preview/route.js');
  const ROOT = process.cwd().replace(/\\/g, '/');
  const inside = resolvePreviewFile('public/generated/advert-1.mp4');
  eq(inside.ok, true, 'a project-relative video resolves');
  eq(inside.ok && inside.abs.replace(/\\/g, '/').startsWith(ROOT), true, 'and stays inside the project');
  for (const escape of ['../secrets.env', '../../.env', 'public/../../.env', '..\\..\\.env', '/etc/passwd', 'C:/Windows/win.ini']) {
    const r = resolvePreviewFile(escape);
    (r.ok === false && r.status === 403 ? ok(`refused (403): ${escape}`) : bad(`${escape} was NOT refused — resolvePreviewFile returned ${JSON.stringify(r)}`));
  }
  eq(resolvePreviewFile('').status, 400, 'empty path is a 400');
  eq(resolvePreviewFile('.env').status, 400, 'a non-video extension is refused');
  eq(resolvePreviewFile('public/generated/../../../../etc/hosts.mp4').ok, false, 'a video extension does not buy an escape');

  const previewRoute = readFileSync('src/app/api/social/tiktok/preview/route.js', 'utf8');
  has(previewRoute, 'requireAuth(request)', 'the preview route stays behind the auth gate');
  has(previewRoute, "request.headers.get('range')", 'the preview route supports Range so duration and seeking work');

  const route = readFileSync('src/app/api/social/tiktok/creator-info/route.js', 'utf8');
  has(route, 'normaliseCreatorInfo', 'creator-info route normalises the response');
  has(route, 'creatorInfoFailure', 'creator-info route separates quota from auth');
  has(route, 'requireAuth', 'creator-info route stays behind the auth gate');

  const pub = readFileSync('src/lib/social.js', 'utf8');
  has(pub, 'brand_content_toggle: brandContentToggle', 'the publish library forwards brand_content_toggle');
  has(pub, 'brand_organic_toggle: brandOrganicToggle', 'the publish library forwards brand_organic_toggle');
  const pubRoute = readFileSync('src/app/api/tiktok/publish/route.js', 'utf8');
  has(pubRoute, 'disableComment: !!body.disableComment', 'the direct publish route forwards disable_comment');

  const publisher = readFileSync('src/lib/publisher.js', 'utf8');
  has(publisher, 'brandContentToggle: target.brandContentToggle || false', 'the multi-platform publisher forwards brand_content_toggle');
  has(publisher, 'disableComment: target.disableComment || false', 'the multi-platform publisher forwards disable_comment');
}

console.log(`\n${failures === 0 ? 'TIKTOK UX PROOF PASSED' : `TIKTOK UX PROOF FAILED - ${failures} problem(s)`}`);
process.exit(failures === 0 ? 0 : 1);
