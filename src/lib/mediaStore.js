import { put, del } from '@vercel/blob';

/**
 * Durable media storage for content that has to outlive a serverless instance.
 *
 * WHY THIS EXISTS. Measured on the Vercel deployment: `process.cwd()` is
 * `/var/task`, which is READ-ONLY, so every write threw EROFS and 500s. The
 * workaround in place routes JSON state to `/tmp/aigen-local` - which works for
 * config, but means an uploaded video is WIPED ON EVERY REDEPLOY and is invisible
 * to any other instance. That made the TikTok Content Posting API unusable: both
 * transfer methods need the bytes to still exist at publish time
 * (PULL_FROM_URL needs a public URL on the verified domain, FILE_UPLOAD needs the
 * file on disk), and on Vercel neither could ever be true.
 *
 * Vercel Blob is private (store_U3LpTKRtePfrjazA, region lhr1). Files are NOT
 * reachable by URL - every read needs authentication - which is why
 * src/app/api/public/media/route.js exists and why it is the ONLY way bytes leave
 * the store.
 *
 * Why private and not public: public blob URLs are permanent, guessable if the
 * name is, and get copied into TikTok's CDN on first fetch. Unreleased AI
 * storefront and build footage should not be published that way. Access mode
 * cannot be changed after store creation, so this was a one-shot decision.
 *
 * NOTE ON CREDENTIALS. Inside Vercel the SDK prefers OIDC (VERCEL_OIDC_TOKEN +
 * BLOB_STORE_ID), which Vercel injects and rotates automatically.
 * BLOB_READ_WRITE_TOKEN is only needed when running outside Vercel - CI, or the
 * local Docker container - and is read from the environment here rather than
 * hardcoded, so it is never in the source.
 */

/** True when Blob credentials are present, so callers can fail loudly, not silently. */
export function blobConfigured() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

const STORE = process.env.BLOB_STORE_ID || undefined;

/**
 * Store an image or video durably in the private Blob store.
 *
 * `addRandomSuffix` is on deliberately: even though the store is private and
 * nothing is served without a signed link, a predictable pathname plus a leaked
 * link would otherwise allow overwriting one video with another. A random suffix
 * makes the stored object itself unguessable, so a leaked signed URL can only
 * ever read the one file it was issued for.
 *
 * @returns {{ url: string, pathname: string }} the private blob URL (NOT public)
 */
export async function putMedia(pathname, body, contentType) {
  const isVideo = String(contentType || '').startsWith('video/');
  const safePrefix = isVideo ? 'videos' : 'images';
  const name = String(pathname || '').replace(/^.*[\\/]/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!name) throw new Error('A media filename is required.');
  if (!isVideo && !String(contentType || '').startsWith('image/')) {
    throw new Error('Only images and videos can be stored as Owner Portal media.');
  }

  const result = await put(`${safePrefix}/${name}`, body, {
    access: 'private',
    addRandomSuffix: true,
    contentType,
    token: process.env.BLOB_READ_WRITE_TOKEN,
    storeId: STORE,
  });

  return { url: result.url, pathname: result.pathname };
}

export async function putVideo(pathname, body, contentType) {
  if (!String(contentType || '').startsWith('video/')) {
    throw new Error('A video content type is required.');
  }
  return putMedia(pathname, body, contentType);
}

export async function deleteVideo(url) {
  if (!url) return null;
  return del(url, { token: process.env.BLOB_READ_WRITE_TOKEN });
}

/** Private-store blob URLs carry `private.` in the hostname; public ones `public.`. */
export function isPrivateBlobUrl(url) {
  return /\.private\.blob\.vercel-storage\.com\//i.test(String(url || ''));
}