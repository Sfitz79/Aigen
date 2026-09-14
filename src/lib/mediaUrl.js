import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config';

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
    return `${publicBaseUrl()}/api/media?f=${encodeURIComponent(m[1])}`;
  }
  return `${publicBaseUrl()}${s.startsWith('/') ? s : `/${s}`}`;
}