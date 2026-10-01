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
 */
function runtimeRoot() {
  return ON_VERCEL ? '/tmp/aigen-local/runtime' : dataFile('runtime');
}

function bundlePath(parts) {
  return path.join(process.cwd(), ...parts);
}

function runtimePath(parts) {
  return path.join(runtimeRoot(), ...parts);
}

/** Where a write for this logical path should actually land. */
export function writePath(...parts) {
  return ON_VERCEL ? runtimePath(parts) : bundlePath(parts);
}

/**
 * Read JSON for a logical bundle-relative path, preferring a value this
 * instance already wrote. Never throws: returns `fallback` if absent/corrupt.
 */
export function readRuntimeJson(parts, fallback = null) {
  if (ON_VERCEL) {
    try {
      const p = runtimePath(parts);
      if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch { /* fall through to the bundled seed */ }
  }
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
