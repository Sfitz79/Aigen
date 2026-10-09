import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG } from './config.js';

const CACHE_DIR = path.join(process.cwd(), 'public', 'generated', 'footage-cache');
const DOWNLOAD_DIR = path.join(process.cwd(), 'public', 'generated', 'footage');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const videoExt = ['mp4', 'webm', 'mov', 'mkv'];

function ensureDirs() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
}

function cacheKey(provider, query, orientation, width, height) {
  const raw = `${provider}:${query}:${orientation}:${width || ''}:${height || ''}`;
  return crypto.createHash('md5').update(raw).digest('hex');
}

function readCache(key) {
  const fp = path.join(CACHE_DIR, `${key}.json`);
  try {
    const data = JSON.parse(fs.readFileSync(fp, 'utf8').replace(/^\uFEFF/, ''));
    if (Date.now() - data.ts < CACHE_TTL_MS) return data.results;
    fs.unlinkSync(fp);
  } catch {}
  return null;
}

function writeCache(key, results) {
  try {
    fs.writeFileSync(path.join(CACHE_DIR, `${key}.json`), JSON.stringify({ ts: Date.now(), results }), 'utf8');
  } catch {}
}

function orientationStr(w, h) {
  if (!w || !h) return 'landscape';
  return h > w ? 'portrait' : 'landscape';
}

function bestFile(files, targetW, targetH) {
  if (!files?.length) return null;
  const scored = files.map((f) => {
    const w = f.width || 0;
    const h = f.height || 0;
    const diff = targetW && targetH ? Math.abs(w - targetW) + Math.abs(h - targetH) : 0;
    return { ...f, diff };
  });
  scored.sort((a, b) => a.diff - b.diff || (b.width * b.height) - (a.width * a.height));
  return scored[0];
}

async function fetchJson(url, timeoutMs = 15000, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function searchPexels(query, { orientation = 'landscape', perPage = 10, minDuration, maxDuration, width, height } = {}) {
  const apiKey = CONFIG.pexelsApiKey;
  if (!apiKey) throw new Error('Pexels API key not configured. Add PEXELS_API_KEY to .env.local or Settings.');

  const params = new URLSearchParams({
    query,
    per_page: String(Math.min(perPage, 80)),
    orientation,
  });
  if (minDuration) params.set('min_duration', String(minDuration));
  if (maxDuration) params.set('max_duration', String(maxDuration));

  const data = await fetchJson(
    `https://api.pexels.com/videos/search?${params}`,
    20000,
    { Authorization: apiKey }
  );

  return (data.videos || []).map((v) => {
    const file = bestFile(v.video_files, width, height);
    return {
      provider: 'pexels',
      id: v.id,
      url: file?.link || v.video_files?.[0]?.link || '',
      width: file?.width || v.width,
      height: file?.height || v.height,
      duration: v.duration,
      image: v.image,
      author: v.user?.name || '',
      authorUrl: v.user?.url || '',
      sourceUrl: v.url || `https://www.pexels.com/video/${v.id}/`,
      title: v.url?.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || '',
    };
  }).filter((r) => r.url);
}

export async function searchPixabay(query, { orientation = 'horizontal', perPage = 10, minWidth, minHeight } = {}) {
  const apiKey = CONFIG.pixabayApiKey;
  if (!apiKey) throw new Error('Pixabay API key not configured. Add PIXABAY_API_KEY to .env.local or Settings.');

  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    per_page: String(Math.min(perPage, 200)),
    video_type: 'all',
  });
  if (orientation === 'portrait') params.set('orientation', 'vertical');
  else params.set('orientation', 'horizontal');
  if (minWidth) params.set('min_width', String(minWidth));
  if (minHeight) params.set('min_height', String(minHeight));

  const data = await fetchJson(
    `https://pixabay.com/api/videos/?${params}`,
    20000
  );

  return (data.hits || []).map((hit) => {
    const vids = hit.videos || {};
    const large = vids.large || vids.medium || vids.small || vids.tiny || {};
    return {
      provider: 'pixabay',
      id: hit.id,
      url: large.url || '',
      width: large.width || 0,
      height: large.height || 0,
      duration: Math.round((hit.duration || 0)),
      image: hit.userImageURL || hit.picture_id || '',
      author: hit.user || '',
      authorUrl: `https://pixabay.com/users/${hit.user}-${hit.user_id}/`,
      sourceUrl: hit.pageURL || '',
      title: hit.tags || '',
    };
  }).filter((r) => r.url);
}

export async function searchFootage(query, opts = {}) {
  const key = cacheKey('all', query, opts.orientation || 'landscape', opts.width, opts.height);
  const cached = readCache(key);
  if (cached) return cached;

  const providers = [];
  if (CONFIG.pexelsApiKey) providers.push('pexels');
  if (CONFIG.pixabayApiKey) providers.push('pixabay');

  if (providers.length === 0) {
    throw new Error('No stock footage API keys configured. Add PEXELS_API_KEY and/or PIXABAY_API_KEY to .env.local or Settings.');
  }

  const orientation = orientationStr(opts.width, opts.height);
  const results = [];

  for (const provider of providers) {
    try {
      let items;
      if (provider === 'pexels') {
        items = await searchPexels(query, { orientation: opts.height > opts.width ? 'portrait' : 'landscape', perPage: opts.perPage || 10, width: opts.width, height: opts.height });
      } else {
        items = await searchPixabay(query, { orientation, perPage: opts.perPage || 10, minWidth: opts.width, minHeight: opts.height });
      }
      results.push(...items);
    } catch (err) {
      console.warn(`Footage search failed for ${provider}:`, err.message);
    }
  }

  writeCache(key, results);
  return results;
}

export async function downloadFootage(url, { filename } = {}) {
  ensureDirs();
  const id = filename || crypto.randomBytes(6).toString('hex');
  const ext = (url.split('?')[0].split('.').pop() || 'mp4').split('/').pop();
  if (!videoExt.includes(ext)) throw new Error(`Unsupported video format: ${ext}`);
  const outPath = path.join(DOWNLOAD_DIR, `${id}.${ext}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; aigen-footage/1.0)' } });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    const buffer = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(outPath, buffer);
    return { path: outPath, size: buffer.length, ext };
  } finally {
    clearTimeout(timer);
  }
}

export async function searchAndDownload(query, opts = {}) {
  const results = await searchFootage(query, opts);
  if (!results.length) throw new Error(`No stock footage found for "${query}".`);

  const deduplicated = deduplicateClips(results);
  const targetDuration = opts.targetDuration || 30;
  const maxClipDuration = opts.maxClipDuration || 6;
  const downloaded = [];
  let totalDuration = 0;

  for (const item of deduplicated) {
    if (totalDuration >= targetDuration + 2) break;
    if (item.duration > 120) continue;
    try {
      const dl = await downloadFootage(item.url, { filename: `${item.provider}-${item.id}` });
      downloaded.push({ ...item, localPath: dl.path, localSize: dl.size });
      totalDuration += Math.min(item.duration, maxClipDuration);
    } catch (err) {
      console.warn(`Failed to download footage ${item.id}:`, err.message);
    }
  }

  return { clips: downloaded, totalDuration, query };
}

export function deduplicateClips(clips) {
  const seen = new Set();
  return clips.filter((c) => {
    const sig = `${c.provider}:${c.id}`;
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  });
}

export function splitIntoSegments(clips, targetDuration, maxClipDuration = 6) {
  const segments = [];
  let remaining = targetDuration;
  const pool = [...clips];
  let poolIdx = 0;

  while (remaining > 0.5 && pool.length > 0) {
    const clip = pool[poolIdx % pool.length];
    poolIdx++;
    const segDuration = Math.min(remaining, clip.duration || maxClipDuration, maxClipDuration);
    segments.push({ ...clip, segDuration });
    remaining -= segDuration;
    if (poolIdx >= pool.length * 2) poolIdx = 0;
  }

  return segments;
}

export function getFootageSettings() {
  return {
    pexelsConfigured: !!CONFIG.pexelsApiKey,
    pixabayConfigured: !!CONFIG.pixabayApiKey,
    cacheDir: CACHE_DIR,
    downloadDir: DOWNLOAD_DIR,
  };
}
