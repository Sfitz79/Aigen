/**
 * TikTok Content Posting API — the publish-screen rules, as pure functions.
 *
 * WHY A SEPARATE MODULE. Every rule in here is something TikTok's Content
 * Sharing Guidelines (last updated 4 Aug 2026) will fail a screencast review
 * over, and every one of them is a plain boolean/string decision. Keeping them
 * out of the React component means `scripts/verify-tiktok-ux.mjs` can exercise
 * the REAL rule that ships rather than a transcription of it — a copy of the
 * logic under test is a second implementation that can disagree with the first,
 * and that mistake has already cost this project an audit round.
 *
 * The panel imports these and does nothing but render their answers.
 *
 * Guidelines: https://developers.tiktok.com/doc/content-sharing-guidelines
 */

export const MUSIC_CONFIRMATION_URL = 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en';
export const BRANDED_CONTENT_POLICY_URL = 'https://www.tiktok.com/legal/page/global/bc-policy/en';

/** Shown when hovering the commercial-content disclosure control. */
export const COMMERCIAL_HOVER_HINT = 'You need to indicate if your content promotes yourself, a third party, or both.';

/** Shown when hovering the "Only me" privacy option while branded content is selected. */
export const BRANDED_PRIVATE_HINT = 'Branded content visibility cannot be set to private';

/** Required notice after a post is submitted (guideline 5d). */
export const PROCESSING_NOTICE = 'After publishing it may take a few minutes to process and appear on your profile.';

export const PROCESSING_NOTICE_SHORT = 'After publishing it may take a few minutes to process and appear on your profile';

/** Privacy levels TikTok can return in `privacy_level_options`, most-open first. */
const PRIVACY_LABELS = {
  PUBLIC_TO_EVERYONE: 'Public',
  MUTUAL_FOLLOW_FRIENDS: 'Friends',
  FOLLOWER_OF_CREATOR: 'Followers',
  SELF_ONLY: 'Only me',
};

export const PRIVATE_PRIVACY = 'SELF_ONLY';

/**
 * Creator info as the UI needs it.
 *
 * The response shape below is the one TikTok documents for
 * POST /v2/post/publish/creator_info/query/ (verified against
 * developers.tiktok.com/doc/content-posting-api-reference-query-creator-info and
 * the official "Get Started - Direct Post" doc, both fetched 2026-10-05):
 *
 *   { data: { creator_avatar_url, creator_username, creator_nickname,
 *             privacy_level_options: [string],
 *             comment_disabled, duet_disabled, stitch_disabled,
 *             max_video_post_duration_sec } , error: { code, message, log_id } }
 *
 * There is NO documented `can_post` field. Some OpenAPI mirrors carry
 * `can_post_more`, so both are honoured, and an explicit `false` on either —
 * or a quota/limit error code — is what flips canPost to false. When TikTok
 * omits the field entirely the account is not flagged, so canPost stays true:
 * that is the documented "not reported" case, not an unproven permission.
 * The publishing gate treats an explicit false as a hard stop.
 */
export function normaliseCreatorInfo(raw) {
  const d = (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object') ? raw.data : (raw || {});
  const flag = (...keys) => {
    for (const k of keys) if (typeof d[k] === 'boolean') return d[k];
    return null;
  };
  const maxDuration = Number(d.max_video_post_duration_sec);
  const options = Array.isArray(d.privacy_level_options)
    ? d.privacy_level_options.filter((o) => typeof o === 'string' && o)
    : [];

  const canPostFlag = flag('can_post', 'can_post_more');
  return {
    ok: true,
    nickname: String(d.creator_nickname || '').trim(),
    username: String(d.creator_username || '').trim(),
    avatarUrl: String(d.creator_avatar_url || '').trim(),
    privacyLevelOptions: options,
    // Defaults: an interaction the creator has NOT disabled stays available.
    commentDisabled: flag('comment_disabled') === true,
    duetDisabled: flag('duet_disabled') === true,
    stitchDisabled: flag('stitch_disabled') === true,
    maxVideoPostDurationSec: Number.isFinite(maxDuration) && maxDuration > 0 ? maxDuration : null,
    canPost: canPostFlag !== false,
    canPostKnown: canPostFlag !== null,
    raw: d,
  };
}

/**
 * Error codes that mean "stop and try again later" rather than "fix your code".
 * Distinguishing these is what lets the UI halt publishing with the right advice
 * instead of a generic failure (guideline 1b).
 */
const QUOTA_ERROR_CODES = new Set([
  '2190010', // user_reach_quota_limit
  '2190011', // user_daily_quota_limit
  '2190015', // post_too_frequent
  '2190032', // unauthenticated / token invalid
]);

export function creatorInfoFailure(message, status) {
  const codeMatch = /\((\d{5,})\)/.exec(String(message || ''));
  const code = codeMatch ? codeMatch[1] : '';
  const quota = QUOTA_ERROR_CODES.has(code);
  return {
    ok: false,
    canPost: false,
    quotaExceeded: quota,
    unauthenticated: status === 401 || /not configured|access token|unauthenticated/i.test(String(message || '')),
    error: String(message || 'TikTok creator info request failed.'),
    errorCode: code,
  };
}

/** Human labels for the privacy dropdown, unknown levels shown verbatim rather than dropped. */
export function privacyLabel(value) {
  return PRIVACY_LABELS[value] || String(value || '').replace(/_/g, ' ').toLowerCase();
}

/**
 * The privacy dropdown. Options come from `privacy_level_options` and nothing
 * else, and there is NO default: the select starts empty and the user must
 * choose (guideline 2b).
 *
 * When branded content is selected, "Only me" is disabled with the required
 * explanation (guideline 3b).
 */
export function privacyOptions(creator, branded) {
  const opts = (creator?.privacyLevelOptions || []).map((value) => {
    const isPrivate = value === PRIVATE_PRIVACY;
    const blockedByBranded = Boolean(branded) && isPrivate;
    return {
      value,
      label: privacyLabel(value),
      disabled: blockedByBranded,
      disabledReason: blockedByBranded ? BRANDED_PRIVATE_HINT : '',
    };
  });
  // Branded content must not survive as a private post: if the user had "Only me"
  // selected and then ticks Branded, switch them to the widest option available.
  if (branded && opts.some((o) => o.value === PRIVATE_PRIVACY && o.disabled) && !opts.some((o) => o.value && !o.disabled)) {
    return { options: opts, forcedValue: '', reason: BRANDED_PRIVATE_HINT };
  }
  return { options: opts, forcedValue: '', reason: '' };
}

/**
 * Resolve the effective privacy level, auto-switching away from private when
 * branded content is selected (guideline 3b, "OR automatically switched to public").
 */
export function resolvePrivacy(selected, creator, branded) {
  const { options, forcedValue, reason } = privacyOptions(creator, branded);
  if (!branded || selected !== PRIVATE_PRIVACY) return { value: selected, switched: false, reason: '' };
  const fallback = options.find((o) => o.value !== PRIVATE_PRIVACY && !o.disabled);
  if (!fallback) return { value: forcedValue, switched: true, reason };
  return { value: fallback.value, switched: true, reason: BRANDED_PRIVATE_HINT };
}

/**
 * Declaration text before the publish button (guideline 2c note + 4).
 * Returned as segments so the links are real anchors in the UI, not markdown
 * that has to be parsed by hand at render time.
 */
export function declarationFor({ commercialEnabled, yourBrand, branded } = {}) {
  const music = { text: 'Music Usage Confirmation', href: MUSIC_CONFIRMATION_URL };
  const policy = { text: 'Branded Content Policy', href: BRANDED_CONTENT_POLICY_URL };
  const brandedSelected = Boolean(commercialEnabled && branded);

  if (brandedSelected) {
    return {
      key: 'branded',
      segments: [
        { text: 'By posting, you agree to TikTok’s ' },
        policy,
        { text: ' and ' },
        music,
        { text: '.' },
      ],
    };
  }
  return {
    key: yourBrand ? 'your-brand' : 'plain',
    segments: [
      { text: 'By posting, you agree to TikTok’s ' },
      music,
      { text: '' },
    ],
  };
}

/** Plain-text form of a declaration, for tests and for copy-paste. */
export function declarationText(selection) {
  return declarationFor(selection).segments.map((s) => (s.href ? `${s.text} (${s.href})` : s.text)).join('');
}

/** The labelling prompt that appears once a commercial option is ticked (guideline 3a). */
export function commercialLabel({ yourBrand, branded } = {}) {
  if (branded) return "Your photo/video will be labeled as 'Paid partnership'";
  if (yourBrand) return "Your photo/video will be labeled as 'Promotional content'";
  return '';
}

/** The blank state the panel must boot into (guideline 2b, 2c, 3a). */
export function initialTikTokForm() {
  return {
    videoPath: '',
    caption: '',
    privacy: '',            // NO default — the user must choose
    allowComment: false,    // none checked by default
    allowDuet: false,
    allowStitch: false,
    commercialEnabled: false, // OFF by default
    yourBrand: false,
    branded: false,
    // AIGC is UNSET, not false. TikTok applies its own default (false) when the
    // field is omitted, and leaving it unset means the payload makes no claim
    // about AI generation unless the creator explicitly asserts one. Asserting
    // either value by default would be a declaration about content the app
    // cannot see.
    isAigc: undefined,
    consentGiven: false,      // no upload without explicit consent
    videoDurationSec: null,
    videoErrored: false,
    // Request lifecycle, not user settings — kept out of the rules on purpose.
    status: 'idle',
    publishId: null,
    result: null,
  };
}

/**
 * Every gate that must pass before a single byte is sent to TikTok
 * (guideline 5c — "must only start sending content after the user has expressly
 * consented"). Returns the reasons in the order the user needs to fix them.
 */
export function validateTikTokForm(form, creator, { loadingCreator = false } = {}) {
  const errors = [];
  const brandedActive = Boolean(form.commercialEnabled && form.branded);
  const privacy = resolvePrivacy(form.privacy, creator, brandedActive).value;

  if (loadingCreator) errors.push('Checking your TikTok details — one moment.');
  if (!creator || creator.ok === false) {
    errors.push('Could not read your TikTok account details. Publishing is paused until they load.');
  } else if (creator.canPost === false) {
    errors.push('TikTok says this account cannot post right now. Try again later.');
  }

  if (!String(form.videoPath || '').trim()) errors.push('Choose a video first.');
  else if (form.videoErrored) errors.push('That video could not be opened — fix the path before publishing.');

  if (creator && creator.ok !== false) {
    if (!privacy) errors.push('Pick who can watch this — TikTok needs you to choose a privacy level.');
    else if (!(creator.privacyLevelOptions || []).includes(privacy)) {
      errors.push(`That privacy level isn’t offered for this account (TikTok allows: ${(creator.privacyLevelOptions || []).map(privacyLabel).join(', ') || 'none returned'}).`);
    }
    if (brandedActive && privacy === PRIVATE_PRIVACY) {
      errors.push(BRANDED_PRIVATE_HINT + '.');
    }
    const duration = Number(form.videoDurationSec);
    const max = creator.maxVideoPostDurationSec;
    if (Number.isFinite(duration) && duration > 0 && max && duration > max) {
      errors.push(`That video is ${Math.round(duration)}s — this account can post up to ${max}s. Trim it and try again.`);
    }
  }

  if (form.commercialEnabled && !form.yourBrand && !form.branded) {
    errors.push(COMMERCIAL_HOVER_HINT);
  }

  if (!form.consentGiven) errors.push('Tick the consent box to confirm you want this uploaded.');

  return { ok: errors.length === 0, errors, privacy };
}

/** The exact object handed to the publish endpoint — nothing extra, nothing missing. */
export function buildTikTokPayload(form, creator) {
  const brandedActive = Boolean(form.commercialEnabled && form.branded);
  const yourBrandActive = Boolean(form.commercialEnabled && form.yourBrand);
  // Fail closed: an interaction the creator switched off upstream stays off even
  // if the state somehow says otherwise. The UI already greys those out — this
  // is the belt to that braces, because a checkbox is not a guarantee.
  const blocked = (flag) => Boolean(creator && creator[flag]);
  return {
    id: 'tiktok',
    videoPath: String(form.videoPath || '').trim(),
    title: String(form.caption || '').split('\n')[0] || 'TikTok post',
    privacyLevel: resolvePrivacy(form.privacy, creator, brandedActive).value,
    // The UI asks "allow"; the API takes "disable". Inverted here, once.
    disableComment: blocked('commentDisabled') || !form.allowComment,
    disableDuet: blocked('duetDisabled') || !form.allowDuet,
    disableStitch: blocked('stitchDisabled') || !form.allowStitch,
    brandContentToggle: brandedActive,
    brandOrganicToggle: yourBrandActive,
    // NO default. This is a declaration to the platform about whether the video
    // is AI-generated, and the panel is filmed gaming-build footage, so asserting
    // true would be a false statement to TikTok AND would let the AIGC label
    // reach a creator who never asked for it. TikTok's default for the parameter
    // is false when omitted, which is also the correct answer here.
    //
    // Deliberately undefined rather than `false`: an auditor reading the payload
    // should see no AIGC claim at all unless the creator explicitly made one.
    // See aigcDisclosure() for how the creator sets it when they need to.
    ...(form.isAigc === true ? { isAigc: true } : {}),
  };
}

/**
 * Whether the AIGC label should be sent, and why.
 *
 * TikTok requires AI-generated content to be labelled so viewers can tell. The
 * label is only correct when the video really is AI-generated, so this is a
 * per-post question for the creator and never an application-wide assumption.
 */
/**
 * Turn a TikTok /video/init/ failure into something the operator can actually act on.
 *
 * WHY THIS EXISTS
 * ---------------
 * The publish lane used to throw whatever TikTok's raw message happened to be. The message
 * that came back most often was "Invalid media_type or post_mode", which is not in TikTok's
 * documented error list at all - it is the *message* of a generic 400 invalid_param, so it
 * names two fields and neither of them is the field that is actually wrong. An operator
 * reading that has no idea what to change, and "try again" is the only remaining move.
 *
 * TikTok publishes the real cause as error.code. These are the documented codes for
 * POST /v2/post/publish/video/init/ (developers.tiktok.com, Direct Post reference, fetched
 * 2026-10-13), each mapped to the action that actually clears it.
 *
 * We are deliberately on the UNAUDITED tier (see docs/genie-state.md, 2026-10-13). Two of
 * these codes are therefore expected, not exceptional, and they are permanent for us until
 * an audit is passed:
 *   - unaudited_client_can_only_post_to_private_accounts
 *   - url_ownership_unverified (only reachable if PULL_FROM_URL is used)
 *
 * @returns {{ code: string, permanent: boolean, guidance: string, raw: string }}
 */
export function explainTikTokInitFailure({ code = '', message = '', status = 0 } = {}) {
  const c = String(code || '').trim();
  const raw = String(message || (c ? `TikTok HTTP ${status}` : 'TikTok rejected the request')).trim();

  const known = {
    // THE ONE THAT ACTUALLY BLOCKS US. TikTok refuses the init call outright when the
    // connected TikTok account is not private. No code change can clear this - the
    // account owner has to switch the account to private in the TikTok app. It is the
    // single most likely reason an otherwise-correct init is rejected on the unaudited
    // tier, and it is invisible in the raw error, which just says invalid_param.
    unaudited_client_can_only_post_to_private_accounts: {
      permanent: true,
      guidance:
        'TikTok only allows unaudited apps to post from a PRIVATE account. Open TikTok → Profile → Settings → Privacy → Account Privacy → set "Private account" to ON, then reconnect the account and try again.',
    },
    // PULL_FROM_URL is only legal once the developer has verified ownership of the URL
    // domain through the Manage Apps → Manage URL properties flow. Our media is served
    // from our own domains but that verification has not been done, so any init that
    // asks TikTok to PULL a URL will be rejected. FILE_UPLOAD sidesteps this entirely.
    url_ownership_unverified: {
      permanent: true,
      guidance:
        'TikTok will only pull a video from a URL domain it has verified as ours. That verification is not done, so this post must be sent as a file upload instead of a URL pull.',
    },
    privacy_level_option_mismatch: {
      permanent: false,
      guidance:
        'TikTok refused the privacy level because it is not one of the options this account actually has. Reconnect the account to refresh the options, then pick again.',
    },
    reached_active_user_cap: {
      permanent: true,
      guidance:
        'TikTok has capped how many different people can post through this app in a 24 hour window. Try again tomorrow.',
    },
    spam_risk_too_many_posts: {
      permanent: false,
      guidance:
        'TikTok says this account has hit its posting limit. Wait for the daily cap to clear, then try again.',
    },
    spam_risk_user_banned_from_posting: {
      permanent: true,
      guidance: 'TikTok has this account blocked from posting. That has to be resolved on the TikTok account itself.',
    },
    access_token_invalid: {
      permanent: false,
      guidance: 'The TikTok connection has expired or was revoked. Reconnect TikTok to get a fresh token.',
    },
    scope_not_authorized: {
      permanent: false,
      guidance:
        'The TikTok connection is missing permission to post video. Reconnect TikTok and accept the posting permission when asked.',
    },
    rate_limit_exceeded: {
      permanent: false,
      guidance: 'TikTok is rate limiting this account (6 requests a minute). Wait a moment and try again.',
    },
    invalid_param: {
      permanent: false,
      // invalid_param is TikTok's catch-all 400 and its message frequently names fields
      // that are not the problem. Say so, instead of forwarding a red herring.
      guidance:
        'TikTok rejected the request as malformed but did not say which field. Check the video is a real MP4 under the size limit and the caption is under 2200 characters.',
    },
  };

  const hit = known[c];
  if (hit) {
    return { code: c, permanent: hit.permanent, guidance: hit.guidance, raw };
  }

  // Unmapped: keep the raw text, but do not pretend we understood it. My rule is that a
  // silent fallback must announce itself - an unknown TikTok error is exactly the case
  // where a confident-but-wrong explanation is worse than none.
  return {
    code: c,
    permanent: false,
    guidance: c
      ? `TikTok returned an unrecognised error "${c}". The raw response is kept in the log so it can be mapped.`
      : `TikTok returned HTTP ${status} with no error code. The raw response is kept in the log.`,
    raw,
  };
}

/**
 * Whether a URL pull is even legal for us right now.
 *
 * PULL_FROM_URL requires verified ownership of the URL prefix. We have not done that
 * verification, so a URL pull is a guaranteed rejection - not a slower, riskier option,
 * but a certain one. This exists so a future caller passing videoUrl cannot reintroduce
 * the failure quietly, and so the reason is written down where the choice is made.
 */
export function canUsePullFromUrl() {
  // Flip to true ONLY after "Manage URL properties" verification is completed in the
  // TikTok developer portal and recorded in docs/genie-state.md.
  return false;
}

export function aigcDisclosure(form) {
  const declared = form.isAigc === true;
  return {
    isAigc: declared,
    reason: declared
      ? 'You have marked this video as AI-generated, so TikTok will apply its AI content label.'
      : '',
  };
}

/** Interaction checkboxes, greyed out when the creator disabled them upstream. */
export function interactionOptions(creator) {
  return [
    { key: 'allowComment', label: 'Allow comment', creatorBlocked: Boolean(creator?.commentDisabled), reason: 'Comments are switched off for this account in TikTok settings.' },
    { key: 'allowDuet', label: 'Allow duet', creatorBlocked: Boolean(creator?.duetDisabled), reason: 'Duets are switched off for this account in TikTok settings.' },
    { key: 'allowStitch', label: 'Allow stitch', creatorBlocked: Boolean(creator?.stitchDisabled), reason: 'Stitches are switched off for this account in TikTok settings.' },
  ];
}
