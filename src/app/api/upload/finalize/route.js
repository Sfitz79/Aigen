import { NextResponse } from 'next/server';
import { head } from '@vercel/blob';
import { requireAuth } from '@/lib/apiUtils.js';
import { isDurable } from '@/lib/store.js';
import { blobConfigured, isPrivateBlobUrl } from '@/lib/mediaStore.js';
import { createSignedMediaUrl } from '@/lib/mediaLinks.js';

const MAX_SIZE = 20 * 1024 * 1024;
const OWNER_PATH = /^(images|videos)\/[a-zA-Z0-9._-]{1,180}$/;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

export async function POST(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;
  if (!isDurable()) {
    return NextResponse.json({ error: 'Owner Portal media requires a configured durable database.' }, { status: 503 });
  }
  if (!process.env.AUTH_PASSWORD) {
    return NextResponse.json({ error: 'Private media links require studio authentication to be configured.' }, { status: 503 });
  }
  if (!blobConfigured() || !process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: 'Private Vercel Blob storage is not configured.' }, { status: 503 });
  }

  try {
    const { url } = await request.json();
    if (!isPrivateBlobUrl(url)) {
      return NextResponse.json({ error: 'A private Vercel Blob URL is required.' }, { status: 400 });
    }

    const metadata = await head(url, { token: process.env.BLOB_READ_WRITE_TOKEN });
    if (!OWNER_PATH.test(metadata.pathname) || metadata.size > MAX_SIZE) {
      return NextResponse.json({ error: 'The uploaded file is outside the Owner Portal media limits.' }, { status: 400 });
    }
    const [folder] = metadata.pathname.split('/');
    const allowedTypes = folder === 'images' ? IMAGE_TYPES : VIDEO_TYPES;
    if (!allowedTypes.has(metadata.contentType)) {
      return NextResponse.json({ error: 'The uploaded media type does not match its Owner Portal path.' }, { status: 400 });
    }

    const signed = await createSignedMediaUrl({
      pathname: metadata.url,
      origin: new URL(request.url).origin,
      route: '/api/public/upload-media',
      authPassword: process.env.AUTH_PASSWORD,
    });
    if (!signed.ok) {
      return NextResponse.json({ error: signed.error }, { status: 503 });
    }

    return NextResponse.json({
      url: signed.url,
      filename: metadata.pathname.split('/').pop(),
      type: metadata.contentType,
      size: metadata.size,
      stored: 'private-blob',
      expiresAt: signed.expiresAt,
    });
  } catch (error) {
    return NextResponse.json({ error: `Unable to verify uploaded media: ${error.message}` }, { status: 502 });
  }
}
