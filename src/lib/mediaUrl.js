import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import { verifySignedMedia } from './mediaLinks.js';

export function publicBaseUrl() {
  const cfg = String(CONFIG.publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (cfg) return cfg;
  try {
    const tiktok = String(process.env.TIKTOK_REDIRECT_URI || '').trim();
    if (tiktok) {
      return new URL(tiktok).origin;
    }
  } catch {}
  return `http://127.0.0.1:${process.env.PORT || 3000}`;
}

// Directories under public/ that can back a media reference, and the URL prefix each
// one is served from.
//
// THIS USED TO HANDLE ONLY /generated/. That silently broke every MANUALLY UPLOADED
// image: the Boss attaches an image in Marketing Drafts, it lands in public/uploads/,
// and the post is rejected with "Media file missing at publish time" because this
// resolver could not even recognise the path. Only machine-generated media ever
// worked, which is exactly backwards - the Boss's own image is the one that matters.
// Measured 2026-10-09: uploads/1791551692214-Designer__3_.jpeg existed on disk
// (355 KB) and was still reported missing.
const MEDIA_DIRS = [
  { prefix: '/generated/', dir: 'generated' },
  { prefix: '/uploads/', dir: 'uploads' },
];

function matchMediaDir(url) {
  let s = String(url || '').trim();
  try {
    s = decodeURIComponent(new URL(s, 'http://media.local').pathname);
  } catch {
    return null;
  }
  for (const entry of MEDIA_DIRS) {
    if (!s.startsWith(entry.prefix)) continue;
    const name = s.slice(entry.prefix.length);
    // Reject traversal and nested paths: a media reference is always one filename.
    if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) return null;
    if (!/^[\w .()[\]-]+\.\w+$/.test(name)) return null;
    return { name, dir: entry.dir, prefix: entry.prefix };
  }
  return null;
}

// Local file that backs a media reference, if it exists.
// Guards against posting "fake" URLs to files that were never saved or have
// since been removed — Facebook/Instagram then return "media could not be
// fetched" and the post silently fails.
export function resolveGeneratedFile(url) {
  const hit = matchMediaDir(url);
  if (!hit) return null;
  const abs = path.join(process.cwd(), 'public', hit.dir, hit.name);
  return fs.existsSync(abs) ? hit.name : null;
}

export async function isSignedPrivateMediaUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return false;
  }
  if (url.pathname !== '/api/public/upload-media') return false;
  const pathname = url.searchParams.get('p') || '';
  if (!/^https:\/\/[a-z0-9-]+\.private\.blob\.vercel-storage\.com\/(?:images|videos)\/[a-zA-Z0-9._/-]+$/i.test(pathname) || pathname.includes('..')) {
    return false;
  }
  const verdict = await verifySignedMedia({
    pathname,
    expiresAt: url.searchParams.get('exp'),
    sig: url.searchParams.get('sig'),
    authPassword: process.env.AUTH_PASSWORD,
  });
  return verdict.ok;
}

export function absolutizeMedia(url) {
  if (!url) return '';
  const s = String(url).trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  if (matchMediaDir(s)) {
    // Only absolutize media that actually exists locally — otherwise the URL
    // points at nothing and platforms report "media could not be fetched".
    if (resolveGeneratedFile(s) === null) return '';
    /*
     * THIS USED TO POINT AT `/api/media?f=<name>`, AND THAT COULD NOT WORK.
     *
     * Measured 2026-10-07, unauthenticated, because that is exactly how Facebook
     * and Instagram fetch a PULL_FROM_URL media reference:
     *
     *   https://aigen.pctechguy.app/generated/<file>      200  audio/wav
     *   https://aigen.pctechguy.app/api/media?f=<file>   401
     *
     * `/api/media` is not in PUBLIC_PREFIXES or PUBLIC_PATTERNS, so the auth gate
     * rejects it before the route ever runs. Every media post therefore handed the
     * platform a URL that returns 401 — the private Blob store means there is no
     * other fallback, so these posts could never have succeeded.
     *
     * The static path is strictly better, not merely more convenient. Ranged GET:
     *
     *   /generated/<video>  Range: bytes=0-1023  -> 206, 1024 bytes
     *   /api/media?f=<video> Range: bytes=0-1023  -> 200, 228987 bytes (whole file)
     *
     * `/api/media` readFile()s the entire file and ignores Range entirely, so
     * platforms get the whole video instead of the byte range they asked for.
     *
     * No new exposure: these bytes are already served unauthenticated at
     * /generated/*, and they are generated marketing media, not CRM data. The
     * signed /api/public/media lane (TikTok) is untouched.
     */
    const hit = matchMediaDir(s);
  return `${publicBaseUrl()}${hit.prefix}${hit.name}`;
  }
  return `${publicBaseUrl()}${s.startsWith('/') ? s : `/${s}`}`;
}