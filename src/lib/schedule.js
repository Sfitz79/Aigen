import fs from 'node:fs';
import path from 'node:path';
import { publishPost } from './publisher';
import { absolutizeMedia, resolveGeneratedFile } from './mediaUrl';

const SCHEDULE_FILE = path.join(process.cwd(), 'public', 'schedule', 'schedule.json');
const BACKUP_FILE = path.join(process.cwd(), 'public', 'schedule', 'schedule.backup.json');

const IMAGE_REQUIRED = new Set(['facebook', 'facebook-page', 'facebook-group', 'instagram']);

function readBackup() {
  try {
    const parsed = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  return [];
}

export function readSchedule() {
  try {
    const parsed = JSON.parse(fs.readFileSync(SCHEDULE_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  const backup = readBackup();
  if (backup.length) {
    console.warn(`[schedule] main schedule file missing/unreadable — restoring ${backup.length} entries from backup.`);
    try {
      fs.mkdirSync(path.dirname(SCHEDULE_FILE), { recursive: true });
      fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(backup, null, 2), 'utf8');
      return backup;
    } catch {}
  }
  return [];
}

export function writeSchedule(list) {
  fs.mkdirSync(path.dirname(SCHEDULE_FILE), { recursive: true });
  const writeList = Array.isArray(list) ? list : [];
  if (writeList.length === 0) {
    const current = readSchedule();
    if (current.length) {
      console.warn(`[schedule] REFUSING to write an empty schedule over ${current.length} existing entries (would wipe history).`);
      return;
    }
  }
  try {
    fs.copyFileSync(SCHEDULE_FILE, BACKUP_FILE);
  } catch {}
  fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(writeList, null, 2), 'utf8');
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
      // Never hand platforms a URL to a media file that no longer exists — that
      // is the #1 cause of "The media could not be fetched from this URI"
      // failures. Drop the dead reference and record why.
      const missing = [];
      if (s.imageUrl && resolveGeneratedFile(s.imageUrl) === null) missing.push(`image ${s.imageUrl}`);
      if (s.videoUrl && resolveGeneratedFile(s.videoUrl) === null) missing.push(`video ${s.videoUrl}`);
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
      const results = await publishPost({ message: s.message, imageUrl: absolutizeMedia(s.imageUrl), videoUrl: absolutizeMedia(s.videoUrl), platforms: s.platforms, kind: s.kind });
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
  return { processed: due.length };
}
