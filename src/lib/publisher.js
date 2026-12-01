import fs from 'node:fs';
import {validateProductPost,instagramProductTag} from './catalogueCampaign.js';
import path from 'node:path';
import { fbPublishPage, fbPublishVideo, fbPublishGroup, igPublish, xPublish, redditSubmit, tiktokPublish, threadsPublishText, linkedinPublish } from './social.js';
import { getSocialToken } from './socialAuth.js';
import { CONFIG, dataFile } from './config.js';
import { readPublishedPosts, writePublishedPosts, publishedFilePath } from './publishedStore.js';
import { pushPublishEvent, distributePost } from './socialPipeline.js';
import { gateProduction, qualityGateEnabled } from './qualityGate.js';
import { explainGateFailure, gateFailureMessage } from './gateFailure.js';
import { isPlatformEnabled, disabledPlatforms, publishingBlockedReason, isPublishingEnabled } from './platformAvailability.js';

// published.json is MUTABLE runtime state (recordPublished appends to it), so it
// must live in a writable dir. process.cwd() (/var/task) is READ-ONLY on Vercel
// serverless, which made every write throw EROFS and 500 /api/social/insights.
// dataFile() routes to /tmp/aigen-local on Vercel and .local locally.
//
// FIXED 2026-10-02: three readers (genieTools.js, ownerPortal.js, qualityGate.js)
// were still reading path.join(process.cwd(), 'public', 'schedule', ...), which
// on Vercel is a DIFFERENT directory from this one. Publishes succeeded and were
// invisible to the Ops queue, owner portal and quality gate. All four sites now
// share src/lib/publishedStore.js so the path cannot drift apart again.
const PUBLISHED_FILE = publishedFilePath();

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
    if (stat.size < MIN_IMAGE_BYTES) throw new Error(`${kind} file is suspiciously small (${Math.round(stat.size / 1024)} KB) â€” likely a failed generation.`);
    if (kind === 'image' && !url.endsWith('.mp4') && !url.endsWith('.webm')) {
      try {
        const sharp = (await import('sharp')).default;
        const meta = await sharp(abs).metadata();
        if ((meta.width || 0) < MIN_IMAGE_DIMENSION || (meta.height || 0) < MIN_IMAGE_DIMENSION) {
          throw new Error(`${kind} dimensions are too small (${meta.width}x${meta.height}) â€” minimum is ${MIN_IMAGE_DIMENSION}px. This would look unprofessional on social media.`);
        }
      } catch (e) {
        if (e.message.includes('dimensions')) throw e;
      }
    }
  } catch (e) {
    throw new Error(`Media validation failed: ${e.message}`);
  }
}

function duplicatePlatforms(message, platforms) {
  const posts = readPublished();
  const cutoff = Date.now() - 24 * 3600000;
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 300);
  const msg = norm(message);
  const dups = new Set();
  for (const p of platforms) {
    if (posts.some((x) => new Date(x.date).getTime() >= cutoff && x.platform === p && norm(x.message) === msg)) dups.add(p);
  }
  return dups;
}

export async function publishPost({ message, imageUrl = '', videoUrl = '', platforms = [], gate = true, topic = '', kind = '', bossOverride = null, catalogueProduct = null, productTagMode = 'auto' }) {
  let productPost=null;
  if(catalogueProduct){
    try{productPost=await validateProductPost(catalogueProduct,message);message=productPost.message;}
    catch(error){return platforms.map(p=>({platform:typeof p==='string'?p:p.id,ok:false,error:error.message}));}
  }
  const normalised = platforms.map((p) => (typeof p === 'string' && p === 'facebook') ? 'facebook-page' : (typeof p === 'string' ? p : p?.id));
  // Per-platform dedupe: a partial retry (e.g. X leg failed) must NOT be
  // blocked wholesale because the Facebook leg already took this post â€” only
  // the platforms that genuinely ran this exact message in the last 24h are
  // skipped, the rest still publish.
  const dups = duplicatePlatforms(message, normalised);
  const results = [];
  for (const p of platforms) {
    let label = typeof p === 'string' ? p : p?.id;
    if (label === 'facebook') label = 'facebook-page';
    if (dups.has(label)) {
      results.push({ platform: label, ok: false, error: 'Duplicate detected â€” this exact post was already published to this platform within the last 24 hours.' });
    }
  }
  if (results.length === platforms.length) return results;

  // THE QUALITY GATE â€” Genie is 100% responsible for quality, integrity,
  // accuracy and brand representation across every platform. Fail-closed: if
  // the worker integrity test or the Genie quality check fails (or cannot
  // run), nothing is published. Optional via QUALITY_GATE=0. Platforms already
  // skipped as duplicates are excluded from the gate â€” the gate's own
  // duplicateIssue would otherwise block the whole retry for a partial post.
  if (gate && qualityGateEnabled()) {
    const gatePlatforms = normalised.filter((p) => !dups.has(p));
    const verdict = await gateProduction({ content: message, media: { imageUrl, videoUrl }, platforms: gatePlatforms, topic, kind });
    if (!verdict.passed) {
      // BOSS OVERRIDE, 2026-10-05. The Boss is the final authority and a post he
      // created by hand outranks a machine score. When he says so, it publishes.
      //
      // Deliberately NOT a silent bypass:
      //   - it requires an explicit acknowledgement, so it cannot fire by accident
      //     or from a stale checkbox;
      //   - the gate still RUNS, so the Boss is shown what he is overriding rather
      //     than the problems simply disappearing;
      //   - it is recorded in the published store, so an overridden post is
      //     identifiable later as "published against the gate", which is the
      //     difference between a decision and an accident;
      //   - only a MANUAL caller can pass it. The auto-pilot and schedule lanes
      //     never set bossOverride, so a worker cannot wave its own work through.
      //     If that ever became possible the gate would be decorative.
      const ack = bossOverride && bossOverride.acknowledged === true;
      if (ack) {
        const issues = verdict.integrity?.issues || verdict.issues || [];
        const note = `Published on BOSS OVERRIDE against a failed quality gate (${verdict.summary}). Acknowledged issues: ${issues.length ? issues.join(' | ') : 'none recorded'}.`;
        console.warn(`[publisher] ${note}`);
        try {
          const store = readPublished();
          store.unshift({
            date: new Date().toISOString(),
            platform: 'quality-gate-override',
            message: `[OVERRIDE] ${String(message || '').slice(0, 140)}`,
            imageUrl: '', videoUrl: '',
            overridden: true,
            gateSummary: verdict.summary,
            gateScore: verdict.integrity?.score ?? null,
            issues,
            overrideReason: String(bossOverride.reason || 'Boss decision').slice(0, 300),
          });
          store.length = Math.min(store.length, 500);
          writePublished(store);
        } catch (e) {
          console.error(`[publisher] could not record the override in the published store: ${e?.message || e}`);
        }
      } else {
        /*
         * THE FAILURE MUST NAME THE PROBLEM.
         *
         * This used to store one line - "Quality gate block: Worker integrity test failed
         * (0/100)" - which told the Boss a score and nothing else. The real captured
         * failure was a 49-character markdown HEADING with no caption body, and the
         * message gave no way to learn that. explainGateFailure() groups the gate's own
         * issues into named categories, quotes the offending text and states the edit
         * that clears each one. A note that cannot be acted on is a bug.
         *
         * gateReport is attached to every result so the Owner Portal can show the list
         * properly; error stays a single string for the draft's lastPublishError field.
         */
        const gateReport = explainGateFailure(verdict, message);
        const gateMessage = gateFailureMessage(verdict, message);
        const blocked = gatePlatforms.map((p) => {
          return { platform: p, ok: false, error: gateMessage, qualityGate: verdict, gateReport };
        });
        return results.concat(blocked);
      }
    }
  }

  for (const p of platforms) {
    let label = typeof p === 'string' ? p : p?.id;
    if (label === 'facebook') label = 'facebook-page';
    if (results.some((r) => r.platform === label)) continue;
    const target = typeof p === 'string' ? {} : p;
    // A DISABLED PLATFORM must fail loudly and immediately, before any auth or
    // media work. Without this the lane silently attempts the API call and returns
    // whatever the provider says, which reads as a broken integration rather than
    // a platform that is deliberately switched off.
    //
    // publishingBlockedReason() also covers the PUBLISHING-only case (X, kept for
    // lead generation but not for posting), so both kinds of "don't post here"
    // produce one honest message instead of a provider error.
    const blockedReason = publishingBlockedReason(label);
    if (blockedReason) {
      results.push({
        platform: label,
        ok: false,
        error: blockedReason,
        platformDisabled: true,
      });
      continue;
    }
    if (IMAGE_REQUIRED.has(label) && !imageUrl && !videoUrl) {
      results.push({ platform: label, ok: false, error: `${label} requires an image or video â€” text-only posts are not allowed.` });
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
      let res = null;let nativeProductTag=null;let productTagNotice='Product link included. Native shopping tags are not supported by this publishing channel.';
      if(productPost&&label==='instagram'&&productTagMode!=='off'){
        try{if(videoUrl)throw new Error('Native product tagging for video needs the platform shopping workflow. The product link is included.');nativeProductTag=await instagramProductTag(productPost.product);productTagNotice='Native Instagram product tag submitted.';}
        catch(error){if(productTagMode==='required')throw error;productTagNotice=error.message;}
      }else if(productPost&&productTagMode==='required'){throw new Error('This channel does not support native product tags through this publishing path. Choose link-only posting or the platform shopping workflow.');}
      if (label === 'facebook-page') {
        const t = await getSocialToken('facebook');
        // A Page takes ONE media item per post. When both are supplied the VIDEO wins,
        // because it is the stronger advert and a still of it can follow if wanted -
        // but only ever one of them in this post.
        if (videoUrl) res = await fbPublishVideo(t.pageId, message, t.token, videoUrl);
        else res = await fbPublishPage(t.pageId, message, t.token, imageUrl);
      } else if (label === 'facebook-group') {
        if (!target.groupId) throw new Error('A Facebook group ID is required for group posts.');
        const t = await getSocialToken('facebook');
        res = await fbPublishGroup(target.groupId, message, t.userToken || t.token);
      } else if (label === 'instagram') {
        const t = await getSocialToken('instagram');
        res = await igPublish(t.accountId, message, imageUrl, t.token, videoUrl, nativeProductTag?[nativeProductTag]:[]);
      } else if (label === 'x') {
        const t = await getSocialToken('x');
        res = await xPublish(message, t.token);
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
        res = await threadsPublishText(productPost?(message.replaceAll(productPost.product.url,'').trim().slice(0,Math.max(0,480-productPost.product.url.length))+'\n'+productPost.product.url):message, { imageUrl, videoUrl });
      } else if (label === 'linkedin') {
        // LinkedIn (back per Boss 2026-10-27) is text-first like Threads.
        // Media requires a separate asset-upload dance; text posts ship now.
        if (imageUrl || videoUrl) {
          throw new Error('LinkedIn text posts are wired; image/video posts need the asset-upload lane, which is not built yet. Post text-only or attach nothing.');
        }
        res = await linkedinPublish(message, { authorUrn: target.authorUrn });
      } else throw new Error(`Unknown platform "${label}".`);
      results.push({ platform: label, ok: true, ...(productPost?{catalogueProduct:productPost.product,productTag:{nativeSubmitted:!!nativeProductTag,notice:productTagNotice}}:{}), id: res?.id || res?.post_id || res?.publishId || res?.id?.toString?.() || null });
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
  return readPublishedPosts();
}

function recordPublished(results, message) {
  const posts = readPublishedPosts();
  const now = new Date().toISOString();
  for (const r of results) {
    if (!r.ok || !r.id) continue;
    if (!posts.some((p) => p.platform === r.platform && p.id === r.id)) {
      posts.push({ date: now, platform: r.platform, id: r.id, message: message.slice(0, 500), url: '', insights: null, ...(r.catalogueProduct?{catalogueProduct:r.catalogueProduct,productTag:r.productTag}:{}) });
    }
  }
  writePublishedPosts(posts);
}

export function writePublished(posts) {
  writePublishedPosts(posts);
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

