/**
 * The creator-repost lane must not send posts to a platform that cannot publish, and must
 * not silently consume feed items it could not post.
 *
 * WHY THIS TEST EXISTS
 * --------------------
 * Boss question 2026-10-13: "are creator reposts with credits happening?"
 *
 * Measured answer from the live box: NO. The repost ledger held 61 consumed feed items across
 * 5 creators (Hardware Unboxed 17, JayzTwoCents 13, Gamer Meld 11, Linus Tech Tips 11,
 * Gamers Nexus 9), the queue held 8 repost-* posts, ALL targeting X, ALL in error, and ZERO
 * had ever published.
 *
 * The cause was not flaky: X reports x=false / xReadOnly=true - an app-only token with no
 * user grant - so every repost was routed to the one platform that structurally cannot post.
 * The lane had been written as "X only" because Facebook/Instagram hard-reject text-only
 * posts, which was a correct observation applied to a dead destination.
 *
 * Two failures are guarded here:
 *   1. routing to a platform with no user token (the original bug);
 *   2. burning a feed item as "done" when nothing was posted, so the lane could look busy
 *      while publishing nothing - exactly what 61 consumed items and 0 posts looks like.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-repost-lane.mjs
 */
import { readFileSync } from 'node:fs';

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

const src = readFileSync(new URL('../src/lib/autoPilot.js', import.meta.url), 'utf8');

console.log('\nCREATOR REPOST LANE: it must be able to actually post\n');

check('there is a text-native platform selector', () => {
  if (!/export function textNativePostablePlatforms/.test(src)) {
    throw new Error('no textNativePostablePlatforms()');
  }
});

check('Threads is treated as a connected platform', () => {
  // Threads is connected (measured live 2026-10-13) and is text-native. Omitting it is what
  // left the lane with nowhere to go once X was correctly treated as unusable.
  if (!/s\.connected\?\.threads/.test(src)) throw new Error('threads missing from connectedPlatforms()');
});

check('Reddit is treated as a connected platform', () => {
  if (!/s\.connected\?\.reddit/.test(src)) throw new Error('reddit missing');
});

check('X is only offered while it holds a REAL user token', () => {
  // xReadOnly is exactly the flag that distinguishes "has an app token" from "can post".
  // Reading only s.connected.x would re-admit the read-only case.
  const fn = src.slice(src.indexOf('export function textNativePostablePlatforms'));
  const body = fn.slice(0, fn.indexOf('\n}'));
  if (!/s\.connected\?\.x\s*&&\s*!s\.connected\?\.xReadOnly/.test(body)) {
    throw new Error('X is not gated on the absence of xReadOnly');
  }
});

check('the repost lane no longer hardcodes X as its only destination', () => {
  if (/platforms:\s*\['x'\]/.test(src)) {
    throw new Error("the lane still hardcodes platforms: ['x']");
  }
  if (!/platforms:\s*textNativePostablePlatforms\(\)/.test(src)) {
    throw new Error('the repost lane does not use textNativePostablePlatforms()');
  }
});

check('an unpostable item is NOT recorded as reposted', () => {
  // The bug that made 61 items vanish with 0 posts.
  //
  // Comments are stripped before the check, because this file's own explanation QUOTES the
  // old code (`done[it.link] = {...}`, `used.add(it.link)`). A test that greps raw source
  // therefore matches its own documentation and fails while the code is correct - which is
  // the mirror image of the original bug: a check that cannot tell a fix from its description.
  const idx = src.indexOf('if (!entry.platforms.length)');
  if (idx === -1) throw new Error('no empty-platform guard found');

  // Bound the window to the guard block ITSELF - up to its `continue`. Everything past that is
  // the success path, which legitimately records a real repost in the ledger.
  const after = src.slice(idx);
  const end = after.indexOf('continue;');
  if (end === -1) throw new Error('the guard does not `continue`; it would fall through and post anyway');

  const code = after
    .slice(0, end)
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n');

  if (/done\[it\.link\]\s*=/.test(code)) {
    throw new Error('an unpostable item is still written into the reposted ledger');
  }
  if (/used\.add\(it\.link\)/.test(code)) {
    throw new Error('an unpostable item is still marked as used');
  }
});

check('skipped items are collected and REPORTED rather than silent', () => {
  if (!/skippedUnpublishable\.push/.test(src)) throw new Error('skips are not collected');
  if (!/skippedUnpublishable,/.test(src)) throw new Error('skips are not returned to the caller');
  if (!/no connected text-native platform could carry them/.test(src)) {
    throw new Error('the reason does not explain itself');
  }
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
