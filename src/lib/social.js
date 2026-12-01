const FB = 'https://graph.facebook.com/v21.0';
const X_API = 'https://api.x.com';
const REDDIT_API = 'https://oauth.reddit.com';
const TIKTOK_API = 'https://open.tiktokapis.com/v2';

// Reddit's API rules require a descriptive User-Agent that identifies the
// client and gives a way to get in touch. These calls used to hardcode a bare
// 'aigen-studio/1.0' while the rest of the codebase used the configured
// REDDIT_USER_AGENT, which is the compliant one. Read it once, lazily, so this
// module stays free of a top-level config import cycle.
let redditUaCache = '';
async function redditUserAgent() {
  if (redditUaCache) return redditUaCache;
  try {
    const { CONFIG } = await import('./config.js');
    redditUaCache = String(CONFIG.redditUserAgent || '').trim() || 'aigen-studio/1.0';
  } catch {
    redditUaCache = 'aigen-studio/1.0';
  }
  return redditUaCache;
}

function qs(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, v);
  return s.toString();
}

async function graph(token, path, method = 'GET', body = null) {
  const { fetchWithRetry } = await import('./utils.js');
  const url = `${FB}${path}${method === 'GET' && token ? (path.includes('?') ? '&' : '?') + `access_token=${encodeURIComponent(token)}` : ''}`;
  const opts = { method, headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000) };
  if (method === 'GET') {
    if (!token) throw new Error('Facebook access token is required.');
  } else {
    const form = body ? { ...body, access_token: token } : { access_token: token };
    opts.body = JSON.stringify(form);
  }
  const res = await fetchWithRetry(url, opts, { retries: 2, delayMs: 1000 });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data?.error?.error_user_msg || data?.error?.message || `Facebook HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

export function postUrl(pageId, post) {
  if (post?.permalink_url) return post.permalink_url;
  const id = String(post?.id || '');
  const p = id.includes('_') ? id.split('_').pop() : id;
  return p ? `https://www.facebook.com/${pageId}/posts/${p}` : `https://www.facebook.com/${pageId}/posts`;
}

export function groupPostUrl(groupId, post) {
  if (post?.permalink_url) return post.permalink_url;
  const id = String(post?.id || '');
  const p = id.includes('_') ? id.split('_').pop() : id;
  return p ? `https://www.facebook.com/groups/${groupId}/permalink/${p}/` : '';
}

export async function fbPagePosts(pageId, token, limit = 15) {
  const rich = `message,permalink_url,created_time,full_picture,reactions.summary(total_count),comments.summary(total_count),shares`;
  try {
    const d = await graph(token, `/${pageId}/posts?${qs({ fields: rich, limit })}`);
    if (Array.isArray(d?.data)) return d.data;
    return [];
  } catch {
    try {
      const d = await graph(token, `/${pageId}/posts?${qs({ fields: 'message,permalink_url,created_time', limit })}`);
      if (Array.isArray(d?.data)) return d.data;
    } catch {}
    return [];
  }
}

export async function fbPageInfo(pageId, token) {
  return graph(token, `/${pageId}?${qs({ fields: 'name,fan_count,link,about,website' })}`);
}

export async function fbPostInsights(postId, token, metrics = 'post_impressions_unique,post_engaged_users') {
  const d = await graph(token, `/${postId}/insights?${qs({ metric: metrics })}`);
  const out = {};
  for (const m of d?.data || []) out[m.name] = m.values?.length ? m.values[m.values.length - 1].value : null;
  return out;
}

export async function fbSearchGroups(q, token, limit = 25) {
  return graph(token, `/search?${qs({ q, type: 'group', limit })}`).then((d) => d.data || []);
}

export async function fbGroupFeed(groupId, token, limit = 25) {
  return graph(token, `/${groupId}/feed?${qs({ fields: 'message,permalink_url,created_time,from{id,name}', limit })}`).then((d) => d.data || []);
}

export async function fbMyGroups(token, limit = 500) {
  return graph(token, `/me/groups?${qs({ fields: 'id,name,privacy,member_count', limit })}`).then((d) => d.data || []);
}

export async function fbGroupPosts(groupId, token, limit = 25) {
  return graph(token, `/${groupId}/posts?${qs({ fields: 'message,permalink_url,created_time,from{id,name}', limit })}`).then((d) => d.data || []);
}

export async function fbPublishPage(pageId, message, token, imageUrl = '') {
  if (imageUrl) return graph(token, `/${pageId}/photos`, 'POST', { url: imageUrl, message, published: true });
  return graph(token, `/${pageId}/feed`, 'POST', { message });
}

/**
 * Publish a VIDEO to a Facebook Page.
 *
 * WHY THIS EXISTS: fbPublishPage() only ever called /photos or /feed, so a Facebook Page
 * could not post video at all. Measured on the real Optimiser Pro advert (2026-10-13):
 * Instagram published the 30.3s cut as a Reel and Facebook published only the still
 * image, because there was no code path that could do otherwise. The advert's strongest
 * asset was therefore missing from the platform with the biggest reach.
 *
 * WHY file_url RATHER THAN THE RESUMABLE UPLOAD
 * ---------------------------------------------
 * Meta supports two ways to publish a Page video:
 *   1. POST /{page-id}/videos with file_url - Meta fetches the file itself. One request.
 *   2. The resumable upload flow (rupload.facebook.com) for files Meta cannot fetch.
 * We already absolutize media to a public https URL that Meta demonstrably CAN fetch -
 * it fetched our Instagram media in the same run - so option 1 is the correct one here.
 * The resumable flow adds a Content-Range upload state machine for no benefit and would
 * need its own chunked-upload tests.
 *
 * Meta's model is ONE media item per feed post, so image+video cannot be a single
 * Facebook post. A caller wanting both posts twice.
 */
export async function fbPublishVideo(pageId, message, token, videoUrl) {
  if (!videoUrl) throw new Error('Facebook video posting requires a public video URL.');
  return graph(token, `/${pageId}/videos`, 'POST', {
    file_url: videoUrl,
    description: String(message || ''),
    privacy: 'PUBLIC',
  });
}

export async function fbPublishGroup(groupId, message, token) {
  return graph(token, `/${groupId}/feed`, 'POST', { message });
}

const IG_PUBLISH_MAX_MS = 180000;
const IG_RETRY_DELAY_MS = 10000;

async function igPublishWithBackoff(accountId, creationId, token) {
  const deadline = Date.now() + IG_PUBLISH_MAX_MS;
  let lastErr = '';
  while (Date.now() < deadline) {
    try {
      return await graph(token, `/${accountId}/media_publish`, 'POST', { creation_id: creationId });
    } catch (err) {
      lastErr = String(err?.message || err);
      if (!/not ready|still processing|is not processed|please wait/i.test(lastErr)) throw err;
      await new Promise((r) => setTimeout(r, IG_RETRY_DELAY_MS));
    }
  }
  throw new Error(`Instagram media container ${creationId} not ready after timeout (last: ${lastErr || 'unknown'}).`);
}

export async function igPublish(accountId, caption, imageUrl, token, videoUrl = '', productTags = []) {
  if (!accountId) throw new Error('Instagram account ID is not configured.');
  if (!imageUrl && !videoUrl) throw new Error('Instagram requires a public image or video URL.');
  const media = videoUrl
    ? await graph(token, `/${accountId}/media`, 'POST', { media_type: 'REELS', video_url: videoUrl, caption, share_to_feed: true })
    : await graph(token, `/${accountId}/media`, 'POST', { image_url: imageUrl, caption, ...(productTags.length?{product_tags:JSON.stringify(productTags)}:{}) });
  const creationId = media?.id;
  if (!creationId) throw new Error('Instagram returned no creation id.');
  return igPublishWithBackoff(accountId, creationId, token);
}

export async function messengerSend(pageId, recipientId, message, token, messagingType = 'RESPONSE') {
  if (!pageId) throw new Error('Messenger page ID is not configured (connect Facebook).');
  if (!recipientId) throw new Error('Messenger recipient (PSID) is required.');
  if (!token) throw new Error('Messenger token is not configured.');
  return graph(token, `/${pageId}/messages`, 'POST', {
    recipient: { id: recipientId },
    messaging_type: messagingType,
    message: { text: message },
  });
}

export async function messengerSubscribe(pageId, token) {
  if (!pageId) throw new Error('Messenger page ID is not configured.');
  if (!token) throw new Error('Messenger token is not configured.');
  return graph(token, `/${pageId}/subscribed_apps`, 'POST', {
    subscribed_fields: 'messages,message_reads,message_deliveries,messaging_postbacks,messaging_optins,messaging_referrals',
  });
}

export async function messengerUserProfile(psid, token) {
  if (!psid) throw new Error('Messenger user ID is required.');
  return graph(token, `/${psid}?${qs({ fields: 'id,name,profile_pic' })}`);
}

export async function whatsappSubscribe(businessAccountId, token) {
  if (!businessAccountId) throw new Error('WhatsApp business account ID is not configured.');
  if (!token) throw new Error('WhatsApp API token is not configured.');
  return graph(token, `/${businessAccountId}/subscribed_apps`, 'POST', {
    subscribed_fields: 'messages,message_template_status_update',
  });
}

export async function whatsappSend(phoneNumberId, to, message, token) {
  if (!phoneNumberId) throw new Error('WhatsApp phone number ID is not configured (Settings → Social).');
  if (!to) throw new Error('WhatsApp recipient phone number is required (include country code).');
  if (!token) throw new Error('WhatsApp API token is not configured.');
  return graph(token, `/${phoneNumberId}/messages`, 'POST', {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'text',
    text: { body: message },
  });
}

export async function whatsappSendTemplate(phoneNumberId, to, templateName, templateLanguage, token) {
  if (!phoneNumberId) throw new Error('WhatsApp phone number ID is not configured (Settings → Social).');
  if (!to) throw new Error('WhatsApp recipient phone number is required (include country code).');
  if (!templateName) throw new Error('WhatsApp template name is required.');
  if (!token) throw new Error('WhatsApp API token is not configured.');
  return graph(token, `/${phoneNumberId}/messages`, 'POST', {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: { name: templateName, language: { code: templateLanguage || 'en_US' } },
  });
}

export async function whatsappTemplates(businessAccountId, token) {
  if (!businessAccountId) throw new Error('WhatsApp business account ID is not configured.');
  // A WABA ID is numeric. An @handle here means the env var was filled with an
  // Instagram/Facebook handle, which made Graph 500 with "Object with ID
  // '@pctechguy' does not exist". Fail with a useful message, not a dead call.
  if (!/^\d+$/.test(String(businessAccountId).trim())) {
    throw new Error(
      `WhatsApp Business Account ID must be the numeric WABA id from Meta Business Manager > Accounts > WhatsApp Accounts (got "${businessAccountId}"). ` +
      'An @handle or page name is not valid here.'
    );
  }
  if (!token) throw new Error('WhatsApp API token is not configured.');
  return graph(token, `/${businessAccountId}/message_templates?${qs({ fields: 'name,status,language' })}`).then((d) => d.data || []);
}

export async function xPublish(text, token) {
  if (!token) throw new Error('X API token is not configured.');
  if (/^AAAA/.test(String(token || ''))) {
    throw new Error('X posting needs the connected user account (OAuth) — the configured token is an app-only read token. Connect X in Studio → Social (owner login required).');
  }
  const res = await fetch(`${X_API}/2/tweets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(45000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.title || data?.detail || `X HTTP ${res.status}`);
  return data?.data || {};
}

export async function redditSubmit({ subreddit, title, text, url, flair, nsfw = false }, token) {
  if (!token) throw new Error('Reddit access token is not configured.');
  if (!subreddit) throw new Error('Subreddit is required.');
  if (!title) throw new Error('Post title is required.');
  const body = {
    sr: subreddit.replace(/^r\//, ''),
    title,
    nsfw,
  };
  if (url) {
    body.kind = 'link';
    body.url = url;
  } else {
    body.kind = 'self';
    body.text = text || '';
  }
  if (flair) body.flair_id = flair;
  const res = await fetch(`${REDDIT_API}/api/submit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': await redditUserAgent(),
    },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data?.error?.message || `Reddit HTTP ${res.status}`);
  return { id: data?.data?.name || '', url: data?.data?.url || '' };
}

export function redditThingId(postUrl) {
  const m = /reddit\.com\/r\/[^/]+\/comments\/([a-z0-9]+)/i.exec(String(postUrl || ''));
  return m ? `t3_${m[1]}` : null;
}

/** Post a comment on a Reddit thread (parent resolved from its /comments/<id>/ URL). */
export async function redditComment({ postUrl, text }, token) {
  if (!token) throw new Error('Reddit access token is not configured.');
  const parent = redditThingId(postUrl);
  if (!parent) throw new Error('Not a Reddit post URL — need https://www.reddit.com/r/<sub>/comments/<id>/.');
  const res = await fetch(`${REDDIT_API}/api/comment`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': await redditUserAgent(),
    },
    body: new URLSearchParams({ api_type: 'json', thing_id: parent, text: String(text || '') }).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  const errors = data?.json?.errors || [];
  if (!res.ok || data?.error || (Array.isArray(errors) && errors.length > 0)) {
    const msg = (Array.isArray(errors) && errors[0]?.[1]) || data?.error?.message || data?.message || `Reddit HTTP ${res.status}`;
    throw new Error(msg);
  }
  const created = data?.json?.data?.things?.[0]?.data || {};
  return { id: created?.name || '', parent, url: postUrl };
}

export async function redditSubredditInfo(subreddit, token) {
  const sub = subreddit.replace(/^r\//, '');
  const res = await fetch(`${REDDIT_API}/r/${sub}/about.json`, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': await redditUserAgent() },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Reddit HTTP ${res.status}`);
  const data = await res.json().catch(() => ({}));
  return data?.data || {};
}

export async function tiktokCreatorInfo() {
  const { getSocialToken } = await import('./socialAuth.js');
  const { token } = await getSocialToken('tiktok');
  if (!token) throw new Error('TikTok access token is not configured.');
  const res = await fetch(`${TIKTOK_API}/post/publish/creator_info/query/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: '{}',
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error?.code !== 'ok') {
    throw new Error(data?.error?.message || `TikTok creator info HTTP ${res.status}`);
  }
  return data?.data || {};
}

const TIKTOK_CHUNK_SIZE = 10 * 1024 * 1024; // 10MB chunks

export async function tiktokPublish({
  videoPath,
  caption = '',
  title = '',
  // SELF_ONLY, not PUBLIC_TO_EVERYONE. TikTok restricts every post from an
  // unaudited client to private viewing regardless of what we ask for, so a
  // public default is both wrong (we cannot grant it yet) and misleading (the
  // UI would claim the post is public when TikTok will force it private). The
  // safe default is the most restrictive level the creator's options allow.
  privacyLevel = 'SELF_ONLY',
  disableDuet = false,
  disableComment = false,
  disableStitch = false,
  videoCoverTimestampMs = null,
  brandContentToggle = false,
  brandOrganicToggle = false,
  // false, not true. This flag tells TikTok the video is AI-generated so it can
  // apply the AIGC label. Defaulting it ON mislabels every ordinary gaming build
  // video as AI content - the overwhelming majority of what this account posts is
  // filmed on a camera, not generated. That is a false declaration to the
  // platform, it damages the creator's own reach, and it is precisely the kind of
  // thing an auditor flags under the content sharing guidelines. The human
  // decides per post; the default must not assert something we cannot know.
  isAigc = false,
  videoUrl = null,
}) {
  const { getSocialToken } = await import('./socialAuth.js');
  const { token } = await getSocialToken('tiktok');
  if (!token) throw new Error('TikTok access token is not configured (Settings → Social → TikTok).');

  const fs = await import('node:fs');
  const path = await import('node:path');

  // Determine source type
  const useFileUpload = !videoUrl;
  // PULL_FROM_URL is only legal once we have verified ownership of the URL domain in the
  // TikTok developer portal, which we have not. Until then a URL pull is a CERTAIN
  // rejection (url_ownership_unverified), not a slower option - so refuse it loudly at the
  // call site rather than sending a request we know cannot succeed.
  if (!useFileUpload) {
    const { canUsePullFromUrl } = await import('./tiktokPublishRules.js');
    if (!canUsePullFromUrl()) {
      throw new Error(
        'TikTok will not pull video from a URL unless the URL domain is verified as ours in the developer portal, and that verification has not been done. Send the video as a file upload instead of a URL.'
      );
    }
  }
  if (useFileUpload && (!videoPath || !fs.default.existsSync(videoPath))) {
    throw new Error('Video file not found: ' + videoPath);
  }

  const videoSize = useFileUpload ? fs.default.statSync(videoPath).size : 0;

  /*
   * CHUNK SIZE MUST NEVER EXCEED THE FILE.
   *
   * MEASURED 2026-10-13: TikTok rejected the upload with
   *   "The chunk size is invalid (invalid_params)"
   * for a 2,590,478-byte advert. The chunk size was hardcoded to 10 MB, so
   * total_chunk_count computed to ceil(2590478 / 10485760) = 1 - a single "chunk" that
   * claimed to be 10 MB for a 2.5 MB file. TikTok requires every non-final chunk to be a
   * multiple of 524288 bytes and the final chunk to be the exact remaining bytes; a
   * one-chunk upload whose declared size exceeds the file is not valid.
   *
   * This breaks EVERY video smaller than 10 MB, which is most advert creative, so it was
   * never a TikTok account problem - it was this constant.
   *
   * The fix: clamp the chunk size to the file size and use that SAME value for the
   * declared chunk_size, the chunk count and the read window. Using one variable for all
   * three is deliberate - they were three separate uses of the same constant, and that
   * is how they drifted apart.
   */
  const chunkSize = useFileUpload ? Math.min(TIKTOK_CHUNK_SIZE, videoSize) : TIKTOK_CHUNK_SIZE;
  const totalChunkCount = useFileUpload ? Math.max(1, Math.ceil(videoSize / chunkSize)) : undefined;

  const postInfo = {
    title: (title || caption || '').slice(0, 2200),
    privacy_level: privacyLevel,
    disable_duet: disableDuet,
    disable_comment: disableComment,
    disable_stitch: disableStitch,
    brand_content_toggle: brandContentToggle,
    brand_organic_toggle: brandOrganicToggle,
    is_aigc: isAigc,
  };
  if (videoCoverTimestampMs != null) postInfo.video_cover_timestamp_ms = videoCoverTimestampMs;

  const sourceInfo = useFileUpload
    ? {
        source: 'FILE_UPLOAD',
        video_size: videoSize,
        chunk_size: chunkSize,
        total_chunk_count: totalChunkCount,
      }
    : {
        source: 'PULL_FROM_URL',
        video_url: videoUrl,
      };

  const initData = await fetch(`${TIKTOK_API}/post/publish/video/init/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({ post_info: postInfo, source_info: sourceInfo }),
    signal: AbortSignal.timeout(30000),
  });
  const initDataRes = await initData.json().catch(() => ({}));
  if (!initData.ok || initDataRes.error?.code !== 'ok') {
    // Explain the failure instead of relaying TikTok's raw text. The most common
    // message here is "Invalid media_type or post_mode" - TikTok's catch-all invalid_param,
    // which names two fields and is usually about neither. See explainTikTokInitFailure.
    const { explainTikTokInitFailure } = await import('./tiktokPublishRules.js');
    const explained = explainTikTokInitFailure({
      code: initDataRes?.error?.code || '',
      message: initDataRes?.error?.message || '',
      status: initData.status,
    });
    const err = new Error(`${explained.guidance}${explained.raw ? ` (TikTok said: ${explained.raw})` : ''}`);
    err.tiktokCode = explained.code;
    err.tiktokPermanent = explained.permanent;
    throw err;
  }
  const { upload_url, publish_id } = initDataRes.data || {};
  if (!publish_id) throw new Error('TikTok did not return a publish_id.');

  // If PULL_FROM_URL, TikTok handles the upload
  if (!useFileUpload) {
    return { publishId: publish_id, status: 'processing' };
  }

  // Chunked file upload
  const videoBuf = fs.default.readFileSync(videoPath);
  for (let chunkIndex = 0; chunkIndex < totalChunkCount; chunkIndex++) {
    // Must use the SAME clamped chunkSize that was declared in the init request.
    // Using the 10MB constant here while declaring a clamped size would send the wrong
    // byte range and TikTok would reject it as a size mismatch.
    const start = chunkIndex * chunkSize;
    const end = Math.min(start + chunkSize, videoSize) - 1;
    const chunk = videoBuf.subarray(start, end + 1);

    const chunkRes = await fetch(upload_url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Length': chunk.length.toString(),
        'Content-Range': `bytes ${start}-${end}/${videoSize}`,
      },
      body: chunk,
      signal: AbortSignal.timeout(120000),
    });
    if (!chunkRes.ok) {
      const chunkErr = await chunkRes.text().catch(() => '');
      throw new Error(`TikTok chunk ${chunkIndex + 1}/${totalChunkCount} upload failed (HTTP ${chunkRes.status}): ${chunkErr}`);
    }
  }

  return { publishId: publish_id, status: 'processing' };
}

export async function tiktokCheckStatus(publishId) {
  const { getSocialToken } = await import('./socialAuth.js');
  const { token } = await getSocialToken('tiktok');
  if (!token) throw new Error('TikTok access token is not configured.');
  const res = await fetch(`${TIKTOK_API}/post/publish/status/?publish_id=${publishId}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`TikTok status HTTP ${res.status}`);
  return data?.data || {};
}

const THREADS_HOST = 'https://graph.threads.net';
const THREADS_GRAPH = `${THREADS_HOST}/v1.0`;

async function threadsGraph(token, path, method = 'GET', body = null) {
  const { fetchWithRetry } = await import('./utils.js');
  const url = `${THREADS_GRAPH}${path}${method === 'GET' ? (path.includes('?') ? '&' : '?') + `access_token=${encodeURIComponent(token)}` : ''}`;
  const opts = { method, headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000) };
  if (method !== 'GET') opts.body = JSON.stringify({ ...body, access_token: token });
  const res = await fetchWithRetry(url, opts, { retries: 2, delayMs: 1000 });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data?.error?.message || `Threads HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

export async function threadsPublishText(text, opts = {}) {
  const { getSocialToken } = await import('./socialAuth.js');
  const { token, userId } = await getSocialToken('threads');
  if (!token) throw new Error('Threads access token is not configured.');
  let uid = userId || '';
  let username = '';
  if (!uid) {
    const me = await threadsGraph(token, `/me?fields=id,username`);
    uid = me.id || '';
    username = me.username || '';
  }
  if (!uid) throw new Error('Threads user ID was not resolved.');
  // Threads posts are capped at 500 characters.
  const bodyText = (text || '').length > 497 ? `${(text || '').slice(0, 497)}…` : (text || '');
  const imageUrl = String(opts.imageUrl || '').trim();
  const videoUrl = String(opts.videoUrl || '').trim();
  if(videoUrl&&/^https:\/\//i.test(videoUrl)){
    const container=await threadsGraph(token,`/${uid}/threads`,'POST',{media_type:'VIDEO',video_url:videoUrl,text:bodyText});
    const deadline=Date.now()+90000;
    while(Date.now()<deadline){
      const status=await threadsGraph(token,`/${container.id}?fields=status,error_message`);
      if(status.status==='FINISHED')return threadsGraph(token,`/${uid}/threads_publish`,'POST',{creation_id:container.id});
      if(['ERROR','EXPIRED'].includes(status.status))throw new Error('Threads video processing failed: '+(status.error_message||status.status));
      await new Promise(resolve=>setTimeout(resolve,2500));
    }
    throw new Error('Threads video is still processing. Check its status before retrying.');
  }
  // Threads fetches media from a PUBLIC https URL — a local path is only usable
  // via the public base URL (ngrok), so we only attach truly absolute URLs.
  if (imageUrl && /^https:\/\//i.test(imageUrl)) {
    const container = await threadsGraph(token, `/${uid}/threads`, 'POST', { media_type: 'IMAGE', image_url: imageUrl, text: bodyText });
    const publish = await threadsGraph(token, `/${uid}/threads_publish`, 'POST', { creation_id: container.id });
    const handle = username ? `@${username}` : 'me';
    return { id: publish.id, url: `https://www.threads.net/${handle}/post/${publish.id}` };
  }
  const container = await threadsGraph(token, `/${uid}/threads`, 'POST', { media_type: 'TEXT', text: bodyText });
  const publish = await threadsGraph(token, `/${uid}/threads_publish`, 'POST', { creation_id: container.id });
  const handle = username ? `@${username}` : 'me';
  return { id: publish.id, url: `https://www.threads.net/${handle}/post/${publish.id}` };
}

/**
 * Publish a TEXT post as the authorised LinkedIn member.
 *
 * Endpoint: POST https://api.linkedin.com/rest/posts (versioned REST content
 * API). Requires the w_member_social product grant + access token minted via
 * OAuth2 with openid. Text-only; LinkedIn REST accepts up to 3000 characters
 * for a standard post (member feeds allow up to 3000 visible).
 *
 * Returns { id, url } where url uses the activity id (strip the 'urn:li:share:'
 * prefix and use the numeric id for a permalink style URL).
 */
export async function linkedinPublish(text, opts = {}) {
  const { getSocialToken, linkedinAuthorUrn } = await import('./socialAuth.js');
  const { token, sub } = await getSocialToken('linkedin');
  if (!token) throw new Error('LinkedIn access token is not configured — connect LinkedIn (Settings → Social) first.');
  const author = opts.authorUrn || linkedinAuthorUrn(sub);
  if (!author || !/^urn:li:person:/.test(author)) {
    throw new Error('LinkedIn author URN could not be resolved (member id missing from the stored token). Reconnect LinkedIn or set LINKEDIN_AUTHOR_URN.');
  }
  const commentary = (text || '').slice(0, 3000);
  if (!commentary.trim()) throw new Error('LinkedIn post text is empty.');
  const res = await fetch('https://api.linkedin.com/rest/posts', {
    method: 'POST',
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      accept: 'application/json',
      'LinkedIn-Version': '202401',
      'X-Restli-Protocol-Version': '2.0.0',
    },
    body: JSON.stringify({
      author,
      commentary,
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }),
  }).catch((e) => { throw new Error(`LinkedIn API unreachable: ${e?.message || e}`); });
  const raw = await res.text().catch(() => '');
  if (res.status !== 201 && res.status !== 200) {
    let detail = raw;
    try { const j = JSON.parse(raw); detail = j.message || j.errorDetail || j.status || raw; } catch { /* keep raw */ }
    throw new Error(`LinkedIn post failed (HTTP ${res.status}): ${String(detail).slice(0, 300)}`);
  }
  // 201 order: the new entity id arrives in the x-restli-id (v2) or
  // x-linkedin-id (legacy) header, and sometimes in the body.
  let id = '';
  try {
    const j = raw ? JSON.parse(raw) : {};
    id = j.id || j.value?.id || '';
  } catch { /* header fallback below */ }
  const headerId = res.headers.get('x-restli-id') || res.headers.get('x-restli-partial-update-entity-id') || '';
  id = id || headerId || res.headers.get('x-linkedin-id') || '';
  const activity = id.startsWith('urn:li:activity:') || id.startsWith('urn:li:share:')
    ? id
    : `urn:li:activity:${id}`;
  return { id, url: id ? `https://www.linkedin.com/feed/update/${activity}/` : '' };
}
