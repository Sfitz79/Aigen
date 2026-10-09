import { dataFile } from './config.js';
import fs from 'node:fs';
import path from 'node:path';

const ON_VERCEL = process.env.VERCEL === '1';

/**
 * Runtime-written state must never be written into the deployment bundle.
 *
 * On Vercel process.cwd() is /var/task, which is READ-ONLY and also has no
 * .local directory. Writing a cache/refresh file there throws EROFS (read-only
 * file system) or ENOENT (mkdir), which surfaced as HTTP 500 on ten routes:
 * trends, market, creator-feed, content/items, video/status, video/compose,
 * owner-portal/csv, org and the pcpitstop-backed ones.
 *
 * Design rule kept deliberately narrow:
 *  - Locally (and self-hosted) we write to the ORIGINAL bundled path, so local
 *    behaviour, the public/ assets the UI serves, and every existing script are
 *    completely unchanged.
 *  - Only on Vercel do writes get mirrored to a writable temp dir, and reads
 *    prefer that mirror before falling back to the bundled seed file.
 *
 * That means a value written during one warm lambda is visible to later reads
 * in the same instance, and a cold start still sees the shipped seed.
 *
 * AIGEN_DATA_DIR NOW APPLIES HERE TOO. The serverless root used to be a literal
 * '/tmp/aigen-local/runtime', which meant the override moved every dataFile() and
 * every durable store but NOT the runtime mirror - a partial override. That is
 * worse than useless: a test that sets AIGEN_DATA_DIR to sandbox a cold start
 * believes it has isolated every write path, and has not, so a test can pass for
 * a reason that has nothing to do with the behaviour under test. This module is
 * imported by scripts/verify-erofs-routes.mjs precisely to exercise it, so the
 * inconsistency was discovered by a test trying to use it and being fooled.
 */
function runtimeRoot() {
  if (ON_VERCEL) return path.join(dataFile('runtime'));
  return dataFile('runtime');
}

/**
 * THE BUNDLE ROOT IS `public/`, AND PARTS ARRAYS WERE NOT CONSISTENT ABOUT IT.
 *
 * Measured 2026-10-07, not inferred. Callers pass two different shapes:
 *
 *   ['content', 'market.json']                       (content, market, trends,
 *                                                     creatorFeeds)
 *   ['public', 'content', 'model-intel.json']        (modelIntel, seoOverview,
 *   ['public', 'analytics', 'overview.json']           socialAnalytics, ownerPortal,
 *   ['public', 'builder', ...]                       videoPipeline, route)
 *
 * bundlePath() was `path.join(process.cwd(), ...parts)`, which is correct for the
 * second shape and WRONG for the first: it resolved to `<cwd>/content/...` while
 * the seed actually ships at `<cwd>/public/content/...`. Consequences, all
 * observed rather than guessed:
 *
 *   - The 714-item competitor seed was NEVER read, so /api/competitor/stats
 *     reported 0 sources / 0 items on a box that had the file on disk.
 *   - The market seed (8 items) was never read either; only an earlier
 *     runtime-written copy in a now-deleted `/app/content` produced 49 items,
 *     and that directory held NO volume - recreating the container wiped it and
 *     market/status fell to 0 items, null pulledAt.
 *   - Local and self-hosted behaved differently from Vercel for the same file,
 *     because on Vercel the mirror branch ran and the fallback never matched.
 *
 * Normalising ONE prefix keeps every existing caller correct: a parts array that
 * already starts with 'public' is left alone (it is already rooted there), and
 * anything else is rooted at public/. This is deliberately not a new convention
 * pushed through 20 call sites - it is the bundle's real layout, expressed once.
 */
function normalizeParts(parts) {
  const list = Array.isArray(parts?.[0]) ? parts[0] : parts;
  if (!Array.isArray(list) || list.length === 0) return [];
  return list[0] === 'public' ? list : ['public', ...list];
}

/** True when the caller already rooted the path at `public/`. */
function isPublicRooted(parts) {
  const list = Array.isArray(parts?.[0]) ? parts[0] : parts;
  return Array.isArray(list) && list[0] === 'public';
}

function bundlePath(parts) {
  return path.join(process.cwd(), ...normalizeParts(parts));
}

function runtimePath(parts) {
  return path.join(runtimeRoot(), ...normalizeParts(parts));
}

/**
 * WHERE A WRITE LANDS - AND WHY THE TWO FAMILIES DIFFER.
 *
 * Measured 2026-10-07. There are two families of parts arrays and they have
 * genuinely different requirements, so this is not one rule applied twice:
 *
 *  - `public/...` callers (generated, portal, builder, schedule, analytics) own
 *    files that are either served straight out of public/ by Next, or read by
 *    code that does NOT go through this module - publishedStore.js reads
 *    public/schedule/published.json with its own readFileSync. Locally those MUST
 *    keep writing into the bundle exactly as before; moving them would break
 *    static serving and desync a direct reader. Unchanged from prior behaviour.
 *
 *  - `content/...` callers (market, trends, creator-feed, feeds, items, lead-*
 *    , competitor-*) are pure runtime data with no static consumers: every read
 *    goes through readJson()/readRuntimeJson(), and no client fetches
 *    /content/*.json (verified by grep across src/ and docs/).
 *
 *    Before this fix they wrote to `<cwd>/content/...`, a directory that holds NO
 *    seed and NO volume. It was created on first write and silently lost on every
 *    container recreate - which is how market/status went from 49 items to 0 with
 *    a null pulledAt the moment aigen_app was recreated. Meanwhile the seeds they
 *    SHOULD have been reading live in `<cwd>/public/content/`, which is
 *    git-tracked, so letting writes land there instead would trade ephemeral data
 *    for a permanently dirty working tree (public/content/model-intel.json was
 *    already showing as ` M` for exactly this reason).
 *
 *    So content writes go to the runtime mirror: `dataDir()/runtime/content/...`,
 *    which is `.local/` - gitignored (.gitignore:34 `.local/*`) AND a named Docker
 *    volume (self-hosted_aigen_local -> /app/.local), so it is both commit-safe
 *    and survives a recreate.
 *
 * On Vercel nothing changes: /var/task is read-only, so both families go to the
 * mirror as they always did.
 */
export function writePath(...parts) {
  if (ON_VERCEL) return runtimePath(parts);
  if (isPublicRooted(parts)) return bundlePath(parts);
  return runtimePath(parts);
}

/**
 * Read JSON for a logical bundle-relative path, preferring a value this
 * instance already wrote. Never throws: returns `fallback` if absent/corrupt.
 *
 * The mirror is now consulted on EVERY platform, not just Vercel, because
 * content writes live there locally too. The chain is mirror -> bundled seed ->
 * fallback, so a cold start still sees the shipped 714-item competitor seed and
 * the 8-item market seed, and a warm instance sees its own fresher writes.
 */
export function readRuntimeJson(parts, fallback = null) {
  try {
    const p = runtimePath(parts);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch { /* fall through to the bundled seed */ }
  try {
    return JSON.parse(fs.readFileSync(bundlePath(parts), 'utf8'));
  } catch {
    return fallback;
  }
}

/** Persist JSON for a logical bundle-relative path. Returns the path written. */
export function writeRuntimeJson(parts, data) {
  const p = writePath(...parts);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf8');
  return p;
}

/** Writable variant of a bundle-relative directory (for mkdir + binary output). */
export function writableDir(...parts) {
  const p = writePath(...parts);
  fs.mkdirSync(p, { recursive: true });
  return p;
}

export function isServerless() {
  return ON_VERCEL;
}
