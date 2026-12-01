/**
 * Which social platforms are currently available to publish to.
 *
 * LinkedIn is BACK (Boss, 2026-10-27): its OAuth/publish wiring is in place
 * again, so the platform appears on the connect card once configured and
 * publishes after the member authorisation completes.
 *
 * Reddit is RETIRED. Keep it blocked so connected tokens cannot post - the Boss
 * monitors Reddit manually now (2026-10-27) after the autopilot's Reddit legs
 * failed on every run with 'Subreddit is required'.
 */

const DEFAULT_DISABLED = ['reddit'];
const RETIRED_REASONS = {
  reddit: 'retired 2026-10-27: the Boss monitors Reddit manually, so no automated Reddit publishes. Connected tokens remain in the store but the lane fails closed.',
};

/**
 * Platforms that still EXIST and stay connected, but must never publish.
 * (CEO decision, 2026-10-06: X is kept for lead generation only.)
 *
 * WHY THIS IS A SEPARATE LIST from DEFAULT_DISABLED, and not just "add x to it".
 *
 * Disabling a platform wholesale via DEFAULT_DISABLED does three things at once:
 * it hides the connect card, it removes the platform from the composer, and it
 * blocks publishing. It is WRONG for X, because X is wanted for lead generation -
 * src/lib/leadSearch.js calls /2/tweets/search/recent to find UK buying intent,
 * and that search accepts an app-only token. Hiding X from the connect card
 * because we do not want to post to it would throw away the lane we actually
 * want. So "available" and "may publish" are now different questions.
 *
 * WHY X POSTING IS OFF - cost, measured 2026-10-06 against docs.x.com and our
 * own token. X scrapped the free API tier in February 2026 and moved to prepaid
 * pay-per-use credits, so posting is billed per request:
 *   Post create (text only)        $0.015
 *   Post create (with a URL)       $0.200   <- 13x, and our marketing is link-heavy
 * A link-heavy content calendar is therefore real money for a lane with no
 * measured return yet, while X READS are cheap ($0.005/post read, $0.001 for
 * owned reads). Lead generation is the better use of the same credential.
 *
 * Overridable without a code change: PUBLISHING_DISABLED_PLATFORMS=x to keep it
 * off, or = to allow publishing everywhere.
 */
const DEFAULT_PUBLISHING_DISABLED = ['x'];

/** @returns {string[]} lowercase platform ids that are switched off right now */
export function disabledPlatforms() {
  const raw = process.env.DISABLED_PLATFORMS;
  const configured = raw === undefined ? [] : String(raw)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...DEFAULT_DISABLED, ...configured])];
}

export function isPlatformEnabled(id) {
  return !disabledPlatforms().includes(String(id || '').toLowerCase());
}

/** Filter a platform list to the enabled ones, preserving order. */
export function enabledOnly(list = []) {
  return list.filter((p) => isPlatformEnabled(p?.id));
}

/** @returns {string[]} ids that are connected/available but must not publish */
export function publishingDisabledPlatforms() {
  const raw = process.env.PUBLISHING_DISABLED_PLATFORMS;
  if (raw === undefined) return [...DEFAULT_PUBLISHING_DISABLED];
  return String(raw)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * May this platform be published to?
 *
 * Both lists apply: a wholly-disabled platform is obviously not publishable, and
 * a publish-disabled one is available but off-limits for outbound posts. A
 * platform can also be listed in both without harm.
 */
export function isPublishingEnabled(id) {
  const key = String(id || '').toLowerCase();
  if (!key) return true;
  return isPlatformEnabled(key) && !publishingDisabledPlatforms().includes(key);
}

/** Why publishing is off, for an honest error message. Returns '' when enabled. */
export function publishingBlockedReason(id) {
  const key = String(id || '').toLowerCase();
  if (!key) return '';
  if (!isPlatformEnabled(key)) {
    const retired = RETIRED_REASONS[key];
    if (retired) {
      return `${key} is switched off in this project and ${retired} Re-enable it in src/lib/platformAvailability.js if that changes.`;
    }
    return `${key} is switched off in this project, so this leg was not attempted. It has no credentials configured. Re-enable it in src/lib/platformAvailability.js when it is ready.`;
  }
  if (publishingDisabledPlatforms().includes(key)) {
    return `${key} is connected and used for lead generation, but publishing to it is switched off in this project. X bills every post (a link post costs $0.200), so the posting lane is deliberately off. Re-enable it in src/lib/platformAvailability.js if that changes.`;
  }
  return '';
}

/** Filter to platforms that are both available AND allowed to publish. */
export function publishEnabledOnly(list = []) {
  return list.filter((p) => isPublishingEnabled(p?.id));
}
