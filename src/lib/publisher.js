import fs from 'node:fs';
import path from 'node:path';
import { fbPublishPage, fbPublishGroup, igPublish, xPublish, linkedinPublish, redditSubmit, tiktokPublish, threadsPublishText } from './social';
import { getSocialToken } from './socialAuth';
import { CONFIG } from './config';
import { pushPublishEvent, distributePost } from './socialPipeline';
import { gateProduction, qualityGateEnabled } from './qualityGate';

const PUBLISHED_FILE = path.join(process.cwd(), 'public', 'schedule', 'published.json');

const IMAGE_REQUIRED = new Set(['facebook-page', 'facebook-group', 'instagram']);

const MIN_IMAGE_BYTES = 10 * 1024;
const MIN_IMAGE_DIMENSION = 768;

async function validateMediaFile(url, kind) {
  if (!url) return;
  const abs = url.startsWith('/') ? path.join(process.cwd(), 'public', url) : null;
  if (!abs) return;
  try {
    if (!fs.existsSync(abs)) throw new Error(`${kind} file not found at ${url}`);
    const stat = fs.statSync(abs);
    if (stat.size < MIN_IMAGE_BYTES) throw new Error(`${kind} file is suspiciously small (${Math.round(stat.size / 1024)} KB) — likely a failed generation.`);
    if (kind === 'image' && !url.endsWith('.mp4') && !url.endsWith('.webm')) {
      try {
        const sharp = (await import('sharp')).default;
        const meta = await sharp(abs).metadata();
        if ((meta.width || 0) < MIN_IMAGE_DIMENSION || (meta.height || 0) < MIN_IMAGE_DIMENSION) {
          throw new Error(`${kind} dimensions are too small (${meta.width}x${meta.height}) — minimum is ${MIN_IMAGE_DIMENSION}px. This would look unprofessional on social media.`);
        }
      } catch (e) {
        if (e.message.includes('dimensions')) throw e;
      }
    }
  } catch (e) {
    throw new Error(`Media validation failed: ${e.message}`);
  }
}

function isDuplicate(message, platforms) {
  const posts = readPublished();
  const cutoff = Date.now() - 24 * 3600000;
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 300);
  const msg = norm(message);
  return posts.some((p) => {
    const pDate = new Date(p.date).getTime();
    if (pDate < cutoff) return false;
    if (!platforms.includes(p.platform)) return false;
    return norm(p.message) === msg;
  });
}

export async function publishPost({ message, imageUrl = '', videoUrl = '', platforms = [], gate = true, topic = '', kind = '' }) {
  const normalised = platforms.map((p) => (typeof p === 'string' && p === 'facebook') ? 'facebook-page' : (typeof p === 'string' ? p : p?.id));
  if (isDuplicate(message, normalised)) {
    return platforms.map((p) => {
      const label = typeof p === 'string' ? (p === 'facebook' ? 'facebook-page' : p) : p?.id;
      return { platform: label, ok: false, error: 'Duplicate detected — this exact post was already published within the last 24 hours.' };
    });
  }

  // THE QUALITY GATE — Genie is 100% responsible for quality, integrity,
  // accuracy and brand representation across every platform. Fail-closed: if
  // the worker integrity test or the Genie quality check fails (or cannot
  // run), nothing is published. Optional via QUALITY_GATE=0.
  if (gate && qualityGateEnabled()) {
    const verdict = await gateProduction({ content: message, media: { imageUrl, videoUrl }, platforms: normalised, topic, kind });
    if (!verdict.passed) {
      return platforms.map((p) => {
        const label = typeof p === 'string' ? (p === 'facebook' ? 'facebook-page' : p) : p?.id;
        return { platform: label, ok: false, error: `Quality gate block: ${verdict.summary}`, qualityGate: verdict };
      });
    }
  }

  const results = [];
  for (const p of platforms) {
    let label = typeof p === 'string' ? p : p?.id;
    if (label === 'facebook') label = 'facebook-page';
    const target = typeof p === 'string' ? {} : p;
    if (IMAGE_REQUIRED.has(label) && !imageUrl && !videoUrl) {
      results.push({ platform: label, ok: false, error: `${label} requires an image or video — text-only posts are not allowed.` });
      continue;
    }
    if (imageUrl) {
      try { await validateMediaFile(imageUrl, 'image'); } catch (e) {
        results.push({ platform: label, ok: false, error: e.message });
        continue;
      }
    }
    if (videoUrl) {
      try { await validateMediaFile(videoUrl, 'video'); } catch (e) {
        results.push({ platform: label, ok: false, error: e.message });
        continue;
      }
    }
    try {
      let res = null;
      if (label === 'facebook-page') {
        const t = await getSocialToken('facebook');
        res = await fbPublishPage(t.pageId, message, t.token, imageUrl);
      } else if (label === 'facebook-group') {
        if (!target.groupId) throw new Error('A Facebook group ID is required for group posts.');
        const t = await getSocialToken('facebook');
        res = await fbPublishGroup(target.groupId, message, t.userToken || t.token);
      } else if (label === 'instagram') {
        const t = await getSocialToken('instagram');
        res = await igPublish(t.accountId, message, imageUrl, t.token, videoUrl);
      } else if (label === 'x') {
        const t = await getSocialToken('x');
        res = await xPublish(message, t.token);
      } else if (label === 'linkedin') {
        const t = await getSocialToken('linkedin');
        res = await linkedinPublish(target.author || t.author, message, t.token);
      } else if (label === 'reddit') {
        const t = await getSocialToken('reddit');
        if (!target.subreddit) throw new Error('Subreddit is required for Reddit posts (e.g. r/buildapc).');
        res = await redditSubmit({ subreddit: target.subreddit, title: target.title || message.split('\n')[0].slice(0, 300), text: message, url: target.url, flair: target.flair }, t.token);
      } else if (label === 'tiktok') {
        if (!target.videoPath && !target.videoUrl) throw new Error('Video file path or URL is required for TikTok posts.');
        res = await tiktokPublish({
          videoPath: target.videoPath,
          videoUrl: target.videoUrl,
          caption: message,
          title: target.title || message.split('\n')[0].slice(0, 2200),
          privacyLevel: target.privacyLevel || 'PUBLIC_TO_EVERYONE',
          disableDuet: target.disableDuet || false,
          disableComment: target.disableComment || false,
          disableStitch: target.disableStitch || false,
          brandContentToggle: target.brandContentToggle || false,
          brandOrganicToggle: target.brandOrganicToggle || false,
          isAigc: target.isAigc !== false,
        });
      } else if (label === 'threads') {
        // Threads is text-first: no image required. If an absolute https image
        // URL is available it is attached (Threads fetches media from public URLs).
        res = await threadsPublishText(message, { imageUrl });
      } else throw new Error(`Unknown platform "${label}".`);
      results.push({ platform: label, ok: true, id: res?.id || res?.post_id || res?.publishId || res?.id?.toString?.() || null });
    } catch (err) {
      results.push({ platform: label, ok: false, error: err.message });
    }
  }
  if (results.some((r) => r.ok)) recordPublished(results, message);
  // Content-distribution hook: fan successful publishes out via Activepieces
  // (Mixpost queue, Listmonk newsletter, Matomo tracking). Never blocks publish.
  if (results.some((r) => r.ok)) {
    // Path A: direct distribution (Matomo track + Listmonk campaign + Mixpost).
    distributePost({ message, platforms, imageUrl, videoUrl, results }).catch(() => {});
    // Path B: Activepieces webhook (optional richer orchestration).
    pushPublishEvent({ message, platforms, imageUrl, videoUrl, results }).catch(() => {});
  }
  return results;
}

export function readPublished() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PUBLISHED_FILE, 'utf8'));
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  return [];
}

function recordPublished(results, message) {
  fs.mkdirSync(path.dirname(PUBLISHED_FILE), { recursive: true });
  const posts = readPublished();
  const now = new Date().toISOString();
  for (const r of results) {
    if (!r.ok || !r.id) continue;
    if (!posts.some((p) => p.platform === r.platform && p.id === r.id)) {
      posts.push({ date: now, platform: r.platform, id: r.id, message: message.slice(0, 500), url: '', insights: null });
    }
  }
  fs.writeFileSync(PUBLISHED_FILE, JSON.stringify(posts, null, 2), 'utf8');
}

export function writePublished(posts) {
  fs.mkdirSync(path.dirname(PUBLISHED_FILE), { recursive: true });
  fs.writeFileSync(PUBLISHED_FILE, JSON.stringify(posts, null, 2), 'utf8');
}

export async function uploadVideoToSocial({ videoPath, title, description = '', platforms = ['tiktok', 'youtube', 'instagram'], privacy = 'public' }) {
  const apiKey = CONFIG.uploadPostApiKey;
  if (!apiKey) throw new Error('Upload-Post API key not configured. Add UPLOAD_POST_API_KEY to .env.local.');

  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error('Video file not found for upload.');
  }

  const formData = new FormData();
  formData.append('file', new Blob([fs.readFileSync(videoPath)]), path.basename(videoPath));
  formData.append('user', 'aigen-studio');
  formData.append('title', title?.slice(0, 100) || 'AI Generated Video');
  formData.append('privacy_level', privacy);

  for (const platform of platforms) {
    formData.append('platforms[]', platform);
  }

  if (platforms.includes('youtube')) {
    formData.append('youtube_title', (title || '').slice(0, 100));
    formData.append('youtube_description', description.slice(0, 5000));
    formData.append('youtube_privacy_status', privacy);
    formData.append('contains_synthetic_media', 'true');
  }

  const res = await fetch('https://api.upload-post.com/api/upload', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}` },
    body: formData,
    signal: AbortSignal.timeout(300000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || `Upload-Post HTTP ${res.status}`);

  recordPublished(
    platforms.map((p) => ({ platform: p, ok: true, id: data.request_id })),
    title || 'Video upload'
  );

  return { requestId: data.request_id, status: 'processing', platforms };
}

export async function checkUploadStatus(requestId) {
  const apiKey = CONFIG.uploadPostApiKey;
  if (!apiKey) throw new Error('Upload-Post API key not configured.');

  const res = await fetch(`https://api.upload-post.com/api/uploadposts/status?request_id=${requestId}`, {
    headers: { 'Authorization': `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || `Upload-Post HTTP ${res.status}`);
  return data;
}
