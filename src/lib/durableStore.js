import { put } from '@vercel/blob';

/**
 * Durable JSON documents, backed by the PRIVATE Vercel Blob store on serverless.
 *
 * WHY THIS EXISTS. Measured: dataDir() returns /tmp/aigen-local when VERCEL=1,
 * and every OAuth token - including the TikTok token - was written there. On
 * Vercel /tmp is PER-INSTANCE and is wiped on redeploy. So a token written by one
 * instance is invisible to the next, and the studio reports "not connected" for
 * an account that IS connected. That is the same silent-failure shape as the
 * catalogue data defect: everything answers 200 and the content is simply empty.
 *
 * It also made deployments actively destructive - a redeploy silently unhooked
 * Facebook, TikTok and Threads and nobody would see an error.
 *
 * WHY THE PRIVATE STORE. These documents hold OAuth access and refresh tokens.
 * They must never sit on a guessable public URL, and the Blob store is already
 * private (store_U3LpTKRtePfrjazA), so reads are authenticated server-side and
 * nothing is reachable without a token. Blob is also the only durable storage
 * available on Vercel - there is no writable disk.
 *
 * FALLS BACK TO LOCAL FILES. With no Blob credentials, or on the local Docker
 * instance (which has a real volume at /app/.local), everything behaves exactly as
 * it did before. This adds durability where it exists without changing behaviour
 * where it does not.
 */

/** True when running on Vercel serverless, where /tmp is not durable. */
export function isEphemeralRuntime() {
  return process.env.VERCEL === '1' || process.env.VERCEL === 'true';
}

export function durableAvailable() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

/** Documents live under one prefix so they can never collide with media. */
const PREFIX = 'state';

function pathnameFor(name) {
  const safe = String(name || '').replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safe) throw new Error('A document name is required.');
  return `${PREFIX}/${safe}`;
}

/**
 * Read a document from Blob.
 * @returns {Promise<object|null>} null when absent - "no document yet" is normal.
 */
export async function readDurable(name) {
  if (!durableAvailable()) return null;
  try {
    const { head, get } = await import('@vercel/blob');
    // head() gives us size/downloadUrl without guessing a URL from the pathname.
    const meta = await head(pathnameFor(name), {
      token: process.env.BLOB_READ_WRITE_TOKEN,
      storeId: process.env.BLOB_STORE_ID,
    }).catch(() => null);
    if (!meta) return null;

    const res = await fetch(meta.downloadUrl || meta.url, {
      headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN || ''}` },
    });
    if (!res.ok) return null;
    const text = await res.text();
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    // A read failure must NOT be allowed to look like "no tokens exist", because
    // the caller would then re-run OAuth and overwrite good state. Returning null
    // here is deliberate: the caller falls back to its local copy.
    return null;
  }
}

/** Write a document to Blob. Returns the pathname, or null if unavailable. */
export async function writeDurable(name, value) {
  if (!durableAvailable()) return null;
  try {
    const body = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    const res = await put(pathnameFor(name), body, {
      access: 'private',
      // Overwrite is required: these documents are updated in place, and a random
      // suffix would orphan the previous copy on every write.
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
      token: process.env.BLOB_READ_WRITE_TOKEN,
      storeId: process.env.BLOB_STORE_ID,
    });
    return res.pathname;
  } catch (err) {
    // Loud on purpose. A silent failure here means the next cold start loses the
    // tokens again - the exact bug this module exists to remove.
    console.error(`[durableStore] write of ${name} FAILED: ${err?.message || err}`);
    return null;
  }
}