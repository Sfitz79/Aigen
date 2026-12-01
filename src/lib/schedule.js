import fs from 'node:fs';
import path from 'node:path';
import { publishPost } from './publisher.js';
import { absolutizeMedia, isSignedPrivateMediaUrl, resolveGeneratedFile } from './mediaUrl.js';
import { createSignedMediaUrl } from './mediaLinks.js';
import { makeDurable } from './durable.js';
import { dataFile, ensureDir } from './config.js';

// ── Schedule ─────────────────────────────────────────────────────────────────
// The publish queue. This one is 139 KB of live customer-facing state (real
// messages, platforms, media URLs) and it lived in public/schedule/, which is
// READ-ONLY on Vercel. Worse than a lost write: on Vercel the write threw EROFS
// and the read fell back to the BUNDLED file, so production happily served the
// committed copy of the queue and every new post evaporated on the next cold
// start. A scheduled post that silently doesn't exist is a missed publish.
//
// Durable now. The bundled file is the SEED and the fallback; the write target
// is dataFile() plus Neon. primeSchedule() at the top of a handler,
// flushSchedule() after a mutation.
const BUNDLED_SCHEDULE_FILE = path.join(process.cwd(), 'public', 'schedule', 'schedule.json');
const SCHEDULE_FILE = dataFile('schedule.json');
const BACKUP_FILE = dataFile('schedule.backup.json');
ensureDir(path.dirname(SCHEDULE_FILE));

const IMAGE_REQUIRED = new Set(['facebook', 'facebook-page', 'facebook-group', 'instagram']);

function readArrayFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  return null;
}

const scheduleStore = makeDurable({
  key: 'schedule',
  readLocal: () =>
    // Post-mutation local copy wins; then the bundled seed; then the local backup.
    // The bundled copy must be consulted or a cold start would prime an EMPTY
    // queue from /tmp and the whole content plan would read as "nothing
    // scheduled" — which is also what the health checks report.
    readArrayFile(SCHEDULE_FILE) || readArrayFile(BUNDLED_SCHEDULE_FILE) || readArrayFile(BACKUP_FILE) || [],
  writeLocal: (list) => {
    try {
      // Keep the pre-write copy as a backup. Best-effort, same as before.
      fs.copyFileSync(SCHEDULE_FILE, BACKUP_FILE);
    } catch {}
    try {
      fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch {
      /* surfaced by flush() via /api/health/storage */
    }
  },
  seed: () => [],
});

export const primeSchedule = () => scheduleStore.prime();
export const flushSchedule = () => scheduleStore.flush();

/**
 * Drop the in-memory cache so the next prime() re-reads from scratch.
 *
 * TESTS ONLY, and it exists because the failure this file must never have again
 * is a COLD-START failure - which you cannot observe from a warm process. The
 * durability proof has to be able to re-prime the way a fresh instance would.
 * No route may call this.
 */
export const resetSchedule = () => scheduleStore.reset();

export function readSchedule() {
  const list = scheduleStore.read();
  if (Array.isArray(list) && list.length) return list;
  // A primed-but-empty queue is a real state (an intentionally emptied
  // schedule), so only warn when the durable copy was never primed at all.
  if (!Array.isArray(list) || !list.length) {
    const backup = readArrayFile(BACKUP_FILE);
    if (backup?.length) {
      console.warn(`[schedule] main schedule file missing/unreadable — ${backup.length} entries available in backup.`);
    }
  }
  return Array.isArray(list) ? list : [];
}

export function writeSchedule(list) {
  const writeList = Array.isArray(list) ? list : [];
  if (writeList.length === 0) {
    const current = readSchedule();
    if (current.length) {
      console.warn(`[schedule] REFUSING to write an empty schedule over ${current.length} existing entries (would wipe history).`);
      return { ok: false, reason: 'refused-empty-write', current: current.length };
    }
  }
  // Sync local write, durable write queued. Callers that mutate must await
  // flushSchedule() before responding or the queue can be lost on a cold start.
  scheduleStore.write(writeList);
  return { ok: true, count: writeList.length };
}

const STUCK_PUBLISHING_MS = 10 * 60 * 1000;

export async function runDue() {
  const list = readSchedule();
  const now = Date.now();

  // Watchdog: recover entries stranded in 'publishing' by a crashed or hung
  // publish (e.g. server restart mid-publish). We never auto-retry because the
  // post may have actually gone out — it is flagged for manual review instead.
  for (const s of list) {
    if (s.status !== 'publishing') continue;
    const raw = s.publishingStartedAt || s.updatedAt || s.createdAt || '';
    const started = raw ? new Date(raw).getTime() : NaN;
    const age = Number.isNaN(started) ? Infinity : now - started;
    if (age < STUCK_PUBLISHING_MS) continue;
    s.status = 'error';
    s.error = 'Publish hung or the server restarted mid-publish — marked failed by the scheduler watchdog. Check the platforms before re-posting.';
  }

  const due = list.filter((s) => s.status === 'pending' && new Date(s.scheduledFor) <= now);
  for (const s of due) {
    try {
      s.status = 'publishing';
      s.publishingStartedAt = new Date().toISOString();
      writeSchedule(list);
      for (const [urlKey, blobKey] of [['imageUrl', 'imageBlobUrl'], ['videoUrl', 'videoBlobUrl']]) {
        if (!s[blobKey]) continue;
        const origin = new URL(s[urlKey]).origin;
        const signed = await createSignedMediaUrl({
          pathname: s[blobKey],
          origin,
          route: '/api/public/upload-media',
          authPassword: process.env.AUTH_PASSWORD,
        });
        if (!signed.ok) throw new Error(signed.error);
        s[urlKey] = signed.url;
      }
      // Never hand platforms a URL to a media file that no longer exists — that
      // is the #1 cause of "The media could not be fetched from this URI"
      // failures. Drop the dead reference and record why.
      const missing = [];
      if (s.imageUrl && resolveGeneratedFile(s.imageUrl) === null && !(await isSignedPrivateMediaUrl(s.imageUrl))) missing.push(`image ${s.imageUrl}`);
      if (s.videoUrl && resolveGeneratedFile(s.videoUrl) === null && !(await isSignedPrivateMediaUrl(s.videoUrl))) missing.push(`video ${s.videoUrl}`);
      const needsImage = (s.platforms || []).some((p) => IMAGE_REQUIRED.has(p));
      if (missing.length) {
        if (needsImage) {
          s.status = 'error';
          s.error = `Media file missing at publish time (${missing.join('; ')}) but post targets image-requiring platforms. Cannot post text-only.`;
          writeSchedule(list);
          continue;
        }
        s.imageUrl = '';
        s.videoUrl = '';
        s.mediaError = `Media file missing at publish time — ${missing.join('; ')}. Posting without media.`;
      }
      const results = await publishPost({
        message: s.message,
        imageUrl: absolutizeMedia(s.imageUrl),
        videoUrl: absolutizeMedia(s.videoUrl),
        platforms: s.platforms,
        kind: s.kind,
        catalogueProduct:s.catalogueProduct||null,
        productTagMode:s.productTagMode||'auto',
        bossOverride: s.bossOverride || null,
      });
      // Honest status: 'published' only when EVERY targeted platform took the
      // post; 'partial' when at least one succeeded but others failed (so a
      // Facebook win no longer masks a silent X/IG failure); 'error' when none.
      const okCount = results.filter((r) => r.ok).length;
      s.status = okCount >= results.length && results.length > 0 ? 'published' : (okCount > 0 ? 'partial' : 'error');
      s.publishedAt = new Date().toISOString();
      s.platformResults = results;
      s.error = okCount >= results.length && results.length > 0 ? '' : (results.map((r) => r.error).filter(Boolean).join('; ') || 'Publish failed.');
    } catch (err) {
      s.status = 'error';
      s.error = err.message;
    }
    writeSchedule(list);
  }
  // The watchdog's status changes and every publish result are mutations. A
  // caller that does not await this is exactly how a job reported success while
  // its queue changes died on the next cold start.
  const persisted = await flushSchedule();
  return { processed: due.length, persisted };
}
