import fs from 'node:fs';
import path from 'node:path';

export function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function getFfmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  if (process.platform === 'win32') {
    for (const sub of ['ffmpeg', path.join('release', 'ffmpeg')]) {
      const bundled = path.join(process.cwd(), sub, 'ffmpeg.exe');
      if (fs.existsSync(bundled)) return bundled;
    }
  }
  return 'ffmpeg';
}

export function getFfprobePath() {
  if (process.platform === 'win32') {
    for (const sub of ['ffmpeg', path.join('release', 'ffmpeg')]) {
      const bundled = path.join(process.cwd(), sub, 'ffprobe.exe');
      if (fs.existsSync(bundled)) return bundled;
    }
  }
  return 'ffprobe';
}

export async function fetchWithRetry(url, opts = {}, { retries = 2, delayMs = 1000, backoff = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, opts);
      if (res.ok) return res;
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, delayMs * Math.pow(backoff, attempt)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, delayMs * Math.pow(backoff, attempt)));
      }
    }
  }
  throw lastErr;
}
