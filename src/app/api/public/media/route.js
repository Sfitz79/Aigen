import { NextResponse } from 'next/server';
import { head } from '@vercel/blob';
import { CONFIG } from '@/lib/config';
import { verifySignedMedia } from '@/lib/mediaLinks';
import { resolvePublishedVideo } from '@/lib/publishedMedia';

export const dynamic = 'force-dynamic';

/**
 * Public media route for PULL_FROM_URL.
 *
 * WHY THIS ROUTE EXISTS. TikTok's PULL_FROM_URL fetches the media with a plain
 * anonymous GET and the URL must sit on the domain verified with TikTok. Two
 * facts collide: the Blob store is private (its URLs are not fetchable), and the
 * studio is behind AUTH_PASSWORD (root returns 307 to /login). So without this
 * route, PULL_FROM_URL cannot work at all - and the earlier plan to serve media
 * from the preview route was wrong precisely because that route is auth-gated.
 *
 * It is a PUBLIC endpoint by necessity, so the security is entirely in the
 * signature: every request must carry an HMAC that this app minted for that exact
 * pathname and expiry. No signature, wrong signature, or expired signature is
 * refused - see mediaLinks.js, which fails closed.
 *
 * RANGE SUPPORT IS NOT OPTIONAL. TikTok's fetcher issues ranged GETs on video.
 * Without 206 responses it either re-downloads the whole file on every range or
 * stalls and the upload fails with no useful error. Serving 200 for a range
 * request is a silent failure that looks like a TikTok problem.
 *
 * ONLY PUBLISHABLE VIDEO, resolved by NAME against the publish registry - never a
 * caller-supplied filesystem path. resolvePublishedVideo() is what makes
 * traversal structurally impossible: there is no path input to traverse, only an
 * opaque id that is looked up.
 */

export async function GET(request) {
  const url = new URL(request.url);

  const verdict = await verifySignedMedia({
    pathname: url.searchParams.get('p'),
    expiresAt: url.searchParams.get('exp'),
    sig: url.searchParams.get('sig'),
    authPassword: process.env.AUTH_PASSWORD,
  });
  if (!verdict.ok) {
    return NextResponse.json({ error: verdict.error }, { status: verdict.status });
  }

  // Map the signed pathname to a blob URL via the registry. The pathname was
  // signed, so it cannot be swapped - but resolving it through the registry is
  // still what confines this route to media we chose to publish.
  const target = await resolvePublishedVideo(verdict.pathname);
  if (!target) {
    return NextResponse.json({ error: 'That media is not available.' }, { status: 404 });
  }

  let meta;
  try {
    meta = await head(target.url, {
      token: process.env.BLOB_READ_WRITE_TOKEN,
      storeId: process.env.BLOB_STORE_ID,
    });
  } catch {
    // Say "not available" rather than leaking whether the store is misconfigured.
    return NextResponse.json({ error: 'That media is not available.' }, { status: 404 });
  }

  const size = Number(meta.size) || 0;
  const type = meta.contentType || 'application/octet-stream';
  const range = request.headers.get('range');

  // --- Range ---
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m) {
      let start = m[1] === '' ? null : Number(m[1]);
      let end = m[2] === '' ? null : Number(m[2]);

      if (start === null && end !== null) {
        // Suffix range: last N bytes.
        start = Math.max(0, size - end);
        end = size - 1;
      } else {
        if (start === null) start = 0;
        if (end === null || end >= size) end = size - 1;
      }

      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < size) {
        const chunk = await fetch(target.url, {
          headers: {
            Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN || ''}`,
            Range: `bytes=${start}-${end}`,
          },
        });
        const body = await chunk.arrayBuffer();
        return new NextResponse(body, {
          status: 206,
          headers: {
            'Content-Type': type,
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'private, no-store',
          },
        });
      }
      // Unsatisfiable range: RFC says 416 with the true size, not a silent 200.
      return new NextResponse(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes' },
      });
    }
  }

  // --- Full body ---
  const upstream = await fetch(target.url, {
    headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN || ''}` },
  });
  if (!upstream.ok) {
    return NextResponse.json({ error: 'That media is not available.' }, { status: 404 });
  }

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': type,
      'Content-Length': String(size),
      'Accept-Ranges': 'bytes',
      // Signed, short-lived, and specific to one file: never cache this.
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}