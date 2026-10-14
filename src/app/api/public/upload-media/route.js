import { NextResponse } from 'next/server';
import { get } from '@vercel/blob';
import { verifySignedMedia } from '@/lib/mediaLinks';

export const dynamic = 'force-dynamic';

const PRIVATE_BLOB = /^https:\/\/[a-z0-9-]+\.private\.blob\.vercel-storage\.com\/(?:images|videos)\/[a-zA-Z0-9._/-]+$/i;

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
  if (!PRIVATE_BLOB.test(verdict.pathname) || verdict.pathname.includes('..')) {
    return NextResponse.json({ error: 'That media is not available.' }, { status: 404 });
  }
  const range = request.headers.get('range');
  let blob;
  try {
    blob = await get(verdict.pathname, {
      access: 'private',
      token: process.env.BLOB_READ_WRITE_TOKEN,
      storeId: process.env.BLOB_STORE_ID,
      headers: range ? { Range: range } : undefined,
      useCache: false,
    });
  } catch (error) {
    console.error(`[public-upload-media] private media read failed: ${error?.message || error}`);
    return NextResponse.json({ error: 'That media is not available.' }, { status: 404 });
  }
  if (!blob) return NextResponse.json({ error: 'That media is not available.' }, { status: 404 });

  const contentRange = blob.headers.get('content-range');
  const responseHeaders = new Headers({
    'Content-Type': blob.blob.contentType || 'application/octet-stream',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  });
  for (const name of ['content-length', 'content-range']) {
    const value = blob.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  return new NextResponse(blob.stream, { status: contentRange ? 206 : 200, headers: responseHeaders });
}
