import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readSchedule, writeSchedule } from './schedule.js';
import { dataFile } from './config.js';
import { makeDurable } from './durable.js';
// The draft queue as it stood on the Boss's machine, bundled read-only.
// 3 drafts are still awaiting the Boss's image (newest 2026-09-27) and they
// existed ONLY in .local/boss-inbox.json, which .vercelignore excludes from the
// deployment. So https://aigen.pctechguy.app showed an empty Marketing Drafts
// queue and mandate 15 - draft-first, the Boss attaches an image and approves -
// could not be performed at all on the deployed app.
import inboxSeed from './boss-inbox-seed.json' with { type: 'json' };

const INBOX_FILE = dataFile('boss-inbox.json');

// Boss mandate 2026-09-26: marketing posts are DRAFTED AS TEXT FIRST, then the
// Boss manually creates or selects the image BEFORE any publish. Only these
// kinds auto-publish without the Boss image step (creator reposts carry the
// creator's own media; software adverts reuse approved brand/storefront art).
export const AUTO_AUTH_KINDS = new Set([
  'creator-repost',
  'optimizer-advert',
  'builder-advert',
  'crimson-advert',
  'software-advert',
  'app-advert',
]);

export function isAutoAuthorized(kind = '') {
  return AUTO_AUTH_KINDS.has(kind);
}

/* ------------------------------------------------------------------ */
/* Durable draft queue.                                                  */
/*                                                                       */
/* Same shape as the org and the R&D scout: the synchronous signatures are  */
/* unchanged (16 readInbox call sites), and the value now also lands in     */
/* Neon so it survives a cold start. primeInbox() at the top of a handler,   */
/* flushInbox() after a mutation. Both are no-ops without DATABASE_URL.      */
/*                                                                       */
/* The bundled seed matters as much as the database here: it is what makes  */
/* the Boss's existing awaiting-image drafts visible on the deployed app    */
/* at all, because .local/ never ships.                                     */
/* ------------------------------------------------------------------ */

function readInboxLocal() {
  try {
    const raw = JSON.parse(fs.readFileSync(INBOX_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(raw) && raw.length) return raw;
  } catch {
    /* no runtime state yet - expected on a cold instance */
  }
  return Array.isArray(inboxSeed) ? inboxSeed.map((d) => ({ ...d })) : [];
}

function writeInboxLocal(list) {
  fs.mkdirSync(path.dirname(INBOX_FILE), { recursive: true });
  try {
    fs.copyFileSync(INBOX_FILE, `${INBOX_FILE}.backup.json`);
  } catch { /* no previous file to back up on a cold instance - not an error */ }
  fs.writeFileSync(INBOX_FILE, JSON.stringify(list, null, 2), 'utf8');
}

const durableInbox = makeDurable({ key: 'boss-inbox', readLocal: readInboxLocal, writeLocal: writeInboxLocal });

/** Load the durable draft queue into memory. Await at the top of a handler. */
export const primeInbox = () => durableInbox.prime();
/** Await queued durable writes. Await after a mutation. */
export const flushInbox = () => durableInbox.flush();

export function readInbox() {
  const list = durableInbox.read();
  return Array.isArray(list) ? list : [];
}

export function writeInbox(list) {
  durableInbox.write(Array.isArray(list) ? list : []);
}

export function openDrafts() {
  return readInbox().filter((d) => d.status === 'awaiting-image');
}

/**
 * Queue a marketing draft for Boss image approval. The post is NOT scheduled
 * or published until the Boss attaches/selects an image via approveDraft.
 */
export function queueDraft({ kind = 'marketing', topic = '', message, platforms = ['facebook', 'instagram'], scheduledAt = '', note = '', specs = '', catalogueProduct = null } = {}) {
  const list = readInbox();
  const draft = {
    id: `draft-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    kind: kind || 'marketing',
    ...(catalogueProduct?{catalogueProduct}:{}),
    topic: String(topic || '').slice(0, 400),
    message: String(message || ''),
    platforms: Array.isArray(platforms) && platforms.length ? platforms.slice() : ['facebook', 'instagram'],
    scheduledAt: scheduledAt || new Date(Date.now() + 24 * 3600000).toISOString(),
    note: String(note || '').slice(0, 300),
    specs: String(specs || '').slice(0, 1200),
    status: 'awaiting-image',
    imageUrl: '',
    videoUrl: '',
    createdAt: new Date().toISOString(),
    approvedAt: '',
  };
  list.push(draft);
  writeInbox(list);
  return draft;
}

/**
 * Boss approves a draft by attaching/selecting an image or video. The draft moves into
 * the real schedule (pending) so the auto-pilot publishes it at its slot.
 * `immediate` makes it due NOW, so the scheduler runs it on this very request
 * instead of waiting for the next tick.
 *
 * RETRACTED 2026-10-07: this used to write `status: 'published'` when
 * `immediate` was set, on the reasoning that "auto-post" means published. It does
 * not - nothing in this function contacts Facebook, Instagram or anything else,
 * so it reported a post going out that never did. That is the worst possible
 * failure in this app: the Boss would see a green result, assume the advert was
 * live on his pages, and never check. Status now comes from the publish attempt
 * itself (schedule.runDue -> publishPost -> per-platform results), so it can
 * only ever say 'published' if a platform actually accepted the post.
 *
 * Returns the pending schedule entry, or null if the draft wasn't found.
 */
export function approveDraft(id, { imageUrl, videoUrl, immediate = false, bossOverride = null } = {}) {
  const list = readInbox();
  const idx = list.findIndex((d) => d.id === id && d.status === 'awaiting-image');
  if (idx < 0) return null;
  const draft = list[idx];
  const attachedImage = imageUrl === undefined ? draft.imageUrl || '' : String(imageUrl || '');
  const attachedVideo = videoUrl === undefined ? draft.videoUrl || '' : String(videoUrl || '');
  if (!attachedImage && !attachedVideo) {
    throw new Error('Cannot approve a marketing draft without an image or video — the Boss must create or select the visual first.');
  }
  draft.status = 'approved';
  draft.imageUrl = attachedImage;
  draft.videoUrl = attachedVideo;
  draft.approvedAt = new Date().toISOString();
  writeInbox(list);

  const scheduleList = readSchedule();
  // Immediate means DUE NOW, not already published: the entry stays 'pending'
  // until a publish attempt reports a real outcome.
  const scheduledFor = immediate
    ? new Date().toISOString()
    : (new Date(draft.scheduledAt) > new Date() ? draft.scheduledAt : new Date(Date.now() + 2 * 3600000).toISOString());
  const entry = {
    id: `sched-${Date.now()}-approve`,
    message: draft.message,
    imageUrl: draft.imageUrl,
    videoUrl: draft.videoUrl,
    platforms: draft.platforms.slice(),
    scheduledFor,
    status: 'pending',
    createdAt: new Date().toISOString(),
    error: '',
    platformResults: null,
    kind: draft.kind,
    ...(draft.catalogueProduct?{catalogueProduct:draft.catalogueProduct,productTagMode:'auto'}:{}),
    specs: draft.specs || '',
    ...(draft.imageBlobUrl ? { imageBlobUrl: draft.imageBlobUrl } : {}),
    ...(draft.videoBlobUrl ? { videoBlobUrl: draft.videoBlobUrl } : {}),
    ...(bossOverride ? { bossOverride: { acknowledged: true, reason: String(bossOverride.reason).trim().slice(0, 300) } } : {}),
  };
  scheduleList.push(entry);
  writeSchedule(scheduleList);
  return entry;
}

export function updateDraftMedia(id, { imageUrl, videoUrl, imageBlobUrl = '', videoBlobUrl = '' } = {}) {
  const list = readInbox();
  const idx = list.findIndex((d) => d.id === id);
  if (idx < 0) return { error: `No draft with id ${id}.` };
  if (list[idx].status !== 'awaiting-image') {
    return { error: 'Only drafts awaiting approval can have media changed.' };
  }
  if (typeof imageUrl !== 'string' || typeof videoUrl !== 'string') {
    return { error: 'Provide both imageUrl and videoUrl as strings; use an empty string to clear either attachment.' };
  }
  if (imageUrl.length > 2048 || videoUrl.length > 2048) {
    return { error: 'Media URLs must be no longer than 2048 characters.' };
  }
  list[idx].imageUrl = imageUrl;
  list[idx].videoUrl = videoUrl;
  list[idx].imageBlobUrl = imageBlobUrl;
  list[idx].videoBlobUrl = videoBlobUrl;
  list[idx].lastPublishError = '';
  list[idx].lastPublishGateReport = null;
  list[idx].mediaUpdatedAt = new Date().toISOString();
  writeInbox(list);
  return list[idx];
}

/**
 * Put a draft back in the queue after an approved post failed to publish.
 *
 * approveDraft() marks the draft 'approved' before the publish is attempted, which
 * is correct (the Boss did approve it) but means a failed publish would otherwise
 * remove the item from the queue entirely - the Boss's exact complaint: the row
 * disappears and there is no sign it never went out. Nothing was published, so the
 * work is genuinely still open. The chosen image is kept so the failure can be seen
 * and fixed rather than re-created from scratch.
 *
 * NOT called on 'partial' - if some platforms took the post, the item is not
 * untouched work, and re-queueing it invites a double post.
 */
export function reopenDraft(id, reason = '', gateReport = null) {
  const list = readInbox();
  const idx = list.findIndex((d) => d.id === id && d.status === 'approved');
  if (idx < 0) return null;
  list[idx].status = 'awaiting-image';
  list[idx].reopenedAt = new Date().toISOString();
  list[idx].lastPublishError = String(reason || '').slice(0, 400);
  list[idx].lastPublishGateReport = gateReport && typeof gateReport === 'object' ? gateReport : null;
  writeInbox(list);
  return list[idx];
}

export function dismissDraft(id) {
  const list = readInbox();
  const idx = list.findIndex((d) => d.id === id && d.status === 'awaiting-image');
  if (idx < 0) return false;
  list[idx].status = 'dismissed';
  list[idx].dismissedAt = new Date().toISOString();
  writeInbox(list);
  return true;
}

/**
 * Boss edits a draft's message text before approving. Only drafts still
 * awaiting image can be edited (approved posts are already in the schedule).
 * Returns the updated draft, or { error } if not found / already approved.
 */
export function updateDraftText(id, message) {
  const list = readInbox();
  const idx = list.findIndex((d) => d.id === id);
  if (idx < 0) return { error: `No draft with id ${id}.` };
  if (list[idx].status !== 'awaiting-image') {
    return { error: 'Only drafts awaiting your image can be edited — this one has already been approved or dismissed.' };
  }
  const raw = String(message || '');
  if (!raw.trim()) return { error: 'Message cannot be empty.' };
  list[idx].message = raw;
  list[idx].editedAt = new Date().toISOString();
  writeInbox(list);
  return list[idx];
}

/**
 * Boss edits which platforms a draft will publish to.
 */
export function updateDraftPlatforms(id, platforms) {
  const list = readInbox();
  const idx = list.findIndex((d) => d.id === id);
  if (idx < 0) return { error: `No draft with id ${id}.` };
  if (list[idx].status !== 'awaiting-image') {
    return { error: 'Only drafts awaiting your image can be edited — this one has already been approved or dismissed.' };
  }
  if (!Array.isArray(platforms) || platforms.length === 0) return { error: 'Provide at least one platform.' };
  list[idx].platforms = platforms.slice();
  list[idx].editedAt = new Date().toISOString();
  writeInbox(list);
  return list[idx];
}

/**
 * All drafts (awaiting + approved + dismissed) for the history view.
 */
export function allDrafts() {
  return readInbox();
}

/**
 * Next scheduled time slot for a draft, used by the approve flow.
 */
export function nextDraftSlot({ index = 0, spacingHours = 2, minFromNowHours = 2 } = {}) {
  const base = new Date(Date.now() + minFromNowHours * 3600000);
  return new Date(base.getTime() + index * spacingHours * 3600000).toISOString();
}