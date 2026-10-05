/**
 * Which social platforms are currently available to publish to.
 *
 * WHY THIS EXISTS. LinkedIn had no credentials, no configured author URN and no
 * app registration, yet it was still listed in the composer and the connect
 * cards. Offering a platform that cannot work is worse than not offering it: the
 * Boss ticks it, the post fails at the API, and the failure reads as a bug rather
 * than as "this lane was never switched on".
 *
 * DISABLED, NOT DELETED. The Boss will set LinkedIn up later ("another time"), so
 * the auth routes, the publisher and the config keys all stay in place. Restoring
 * it is one edit here - set the entry to true - and no code has to be rebuilt from
 * history. Deleting the lane would also have broken the redirect URI registered
 * with LinkedIn whenever that is switched on, because the callback route would no
 * longer exist.
 *
 * Set DISABLED_PLATFORMS from the environment so it can be changed without a code
 * change once LinkedIn is ready: DISABLED_PLATFORMS=linkedin to keep it off, or
 * DISABLED_PLATFORMS= to re-enable everything.
 */

const DEFAULT_DISABLED = ['linkedin'];

/** @returns {string[]} lowercase platform ids that are switched off right now */
export function disabledPlatforms() {
  const raw = process.env.DISABLED_PLATFORMS;
  if (raw === undefined) return [...DEFAULT_DISABLED];
  return String(raw)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isPlatformEnabled(id) {
  return !disabledPlatforms().includes(String(id || '').toLowerCase());
}

/** Filter a platform list to the enabled ones, preserving order. */
export function enabledOnly(list = []) {
  return list.filter((p) => isPlatformEnabled(p?.id));
}
