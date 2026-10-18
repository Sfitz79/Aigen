import fs from 'node:fs';
import path from 'node:path';
import { dataFile } from './config.js';

/**
 * Single owner for schedule/published.json (resolved via dataFile(), so .local
 * locally and /tmp/aigen-local on Vercel - NEVER the served public/ copy).
 *
 * WHY THIS MODULE EXISTS (2026-10-02)
 * ===================================
 * published.json was a genuine read/write split, and it is the reason the Ops
 * Centre reported zero campaigns while posts were genuinely publishing.
 *
 *   WRITER  publisher.js -> dataFile('schedule/published.json')
 *   READERS genieTools.js:1599, ownerPortal.js:682, qualityGate.js:40
 *           -> path.join(process.cwd(), 'public', 'schedule', 'published.json')
 *
 * On Vercel those are DIFFERENT DIRECTORIES:
 *   dataFile()  -> /tmp/aigen-local/...          (writable)
 *   process.cwd() -> /var/task/public/schedule/  (read-only deployment bundle)
 *
 * So every publish appended to the writable copy while the Ops queue, the owner
 * portal and the quality gate all read a frozen bundled seed. Posts published
 * successfully and were invisible everywhere they should have appeared. No error
 * was raised anywhere, because reading a valid stale file is not an exception.
 *
 * NOTE ON runtimeStore: it was deliberately NOT used here. runtimeStore mirrors
 * to dataFile('runtime'), which is a THIRD directory - importing it would have
 * fixed the read and silently split the data somewhere new. Both sides must use
 * the SAME dataFile() path, so the helper lives here and everyone shares it.
 *
 * WHY NOT publisher.readPublished()?
 * publisher.js imports qualityGate.js, and qualityGate.js needs to read this
 * file too. Having qualityGate import publisher would create a circular import.
 * This leaf module has no imports back into either, so both can use it safely.
 */

const PUBLISHED_FILE = dataFile('schedule/published.json');

export function publishedFilePath() {
  return PUBLISHED_FILE;
}

/** Read published posts. Never throws; returns [] when absent or corrupt. */
export function readPublishedPosts() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PUBLISHED_FILE, 'utf8').replace(/^﻿/, ''));
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  return [];
}

/** Write published posts. Returns the path written, or null on failure. */
export function writePublishedPosts(posts) {
  try {
    fs.mkdirSync(path.dirname(PUBLISHED_FILE), { recursive: true });
    fs.writeFileSync(PUBLISHED_FILE, JSON.stringify(posts, null, 2), 'utf8');
    return PUBLISHED_FILE;
  } catch (e) {
    // Never swallow: a lost write must be reportable, not silent.
    console.warn(`[publishedStore] write failed at ${PUBLISHED_FILE}: ${e.message}`);
    return null;
  }
}
