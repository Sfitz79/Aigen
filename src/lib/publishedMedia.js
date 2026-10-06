import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { dataFile } from './config.js';

/**
 * The publish registry: which media may be served publicly, and where it lives.
 *
 * WHY A REGISTRY INSTEAD OF A PATH. The obvious implementation of a media route
 * is to accept a pathname and stream that file. That is a filesystem traversal
 * waiting to happen, and this app already has a real precedent for exactly that
 * class of bug (the preview route needed an explicit containment check because a
 * naive version could read /etc/passwd or a .env above the repo).
 *
 * Here there is NO path input at all. A caller supplies an opaque id; the id is
 * looked up in a small JSON registry that maps id -> blob URL. Traversal is
 * structurally impossible because there is nothing to traverse: the route cannot
 * be pointed at a file that was never published here, and the stored blob URLs
 * are produced by putVideo(), not by the caller.
 *
 * VIDEO ONLY, enforced at registration. Non-video extensions are refused at write
 * time so this route can never be used to expose a document.
 */

const VIDEO_EXT = new Set(['.mp4', '.m4v', '.mov', '.webm']);

/**
 * Where the registry lives. On Vercel the data dir is ephemeral, which is
 * acceptable HERE and only here: losing it means previously-minted media links stop
 * resolving (fail-closed, 404), not that anything leaks. The videos themselves live
 * in Blob, so a redeploy does not lose the media - only the ability to look it up.
 *
 * WHY dataFile() AND NOT A HAND-ROLLED PATH. This used to build its own:
 *
 *   path.join(process.cwd(), '.local', 'published-media.json')   // local
 *   path.join('/tmp/aigen-local', 'published-media.json')        // VERCEL
 *
 * Two problems, and the second is the one that bites. The Vercel branch was a
 * LITERAL '/tmp/aigen-local' instead of calling config.dataDir(), which is the exact
 * partial-override trap documented in src/lib/runtimeStore.js: setting
 * AIGEN_DATA_DIR moved every dataFile() and every durable store in the app, but NOT
 * this one. A sandboxed cold-start test would therefore believe it had isolated every
 * write path, and had not - so it could pass for a reason that had nothing to do with
 * the behaviour under test. The local branch also addressed runtime state through
 * process.cwd(), which is the read-only /var/task on Vercel and is the last remaining
 * node scripts/check.mjs failure.
 *
 * dataFile() resolves both correctly and honours the override.
 */
function registryPath() {
  return dataFile('published-media.json');
}

function readRegistry() {
  const file = registryPath();
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    // A corrupt registry must not become an open door. Fail closed to empty.
    return {};
  }
}

function writeRegistry(reg) {
  const file = registryPath();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(reg, null, 2));
}

/** Random, URL-safe id. Not a security boundary on its own - the signature is. */
function makeId() {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Register a published video and return its id.
 * Refuses anything that is not a video extension.
 */
export function registerPublishedVideo({ blobUrl, filename }) {
  const url = String(blobUrl || '').trim();
  if (!url) throw new Error('A blob URL is required.');
  // Only ever point at OUR private store. A caller-supplied URL that names some
  // other host would turn this route into an open proxy.
  if (!/\.private\.blob\.vercel-storage\.com\//i.test(url)) {
    throw new Error('Refusing to publish a blob URL that is not in our private store.');
  }
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (!VIDEO_EXT.has(ext)) {
    throw new Error(`Refusing to publish ${ext || 'a file with no extension'}: only video is publishable.`);
  }

  const id = makeId();
  const reg = readRegistry();
  reg[id] = { url, filename: String(filename || ''), type: ext.slice(1), at: new Date().toISOString() };
  writeRegistry(reg);
  return { id, ...reg[id] };
}

/** Resolve an id to its blob URL. Returns null for anything unknown. */
export async function resolvePublishedVideo(id) {
  const key = String(id || '').trim();
  if (!key) return null;
  const reg = readRegistry();
  const entry = reg[key];
  if (!entry || !entry.url) return null;
  // Defence in depth: re-check the host at READ time too, in case the registry
  // file was edited or synced from elsewhere.
  if (!/\.private\.blob\.vercel-storage\.com\//i.test(entry.url)) return null;
  return { url: entry.url, filename: entry.filename };
}

export function listPublishedVideos() {
  const reg = readRegistry();
  return Object.entries(reg).map(([id, v]) => ({ id, ...v }));
}