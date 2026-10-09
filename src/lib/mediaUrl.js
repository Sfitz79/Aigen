import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';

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

// Local file that backs a `/generated/<file>` media reference, if it exists.
// Guards against posting "fake" URLs to files that were never saved or have
// since been removed — Facebook/Instagram then return "media could not be
// fetched" and the post silently fails.
export function resolveGeneratedFile(url) {
  const s = String(url || '').trim();
  const m = s.match(/^\/generated\/([\w[\].-]+\.\w+)$/i);
  if (!m) return null;
  const abs = path.join(process.cwd(), 'public', 'generated', m[1]);
  return fs.existsSync(abs) ? m[1] : null;
}

export function absolutizeMedia(url) {
  if (!url) return '';
  const s = String(url).trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  const m = s.match(/^\/generated\/([\w[\].-]+\.\w+)$/i);
  if (m) {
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
    return `${publicBaseUrl()}/generated/${m[1]}`;
  }
  return `${publicBaseUrl()}${s.startsWith('/') ? s : `/${s}`}`;
}