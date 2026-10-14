import { NextResponse } from 'next/server';
import { handleUpload } from '@vercel/blob/client';
import { requireAuth } from '@/lib/apiUtils.js';
import { isDurable } from '@/lib/store.js';
import { isServerless } from '@/lib/runtimeStore.js';
import { blobConfigured } from '@/lib/mediaStore.js';

export const runtime = 'nodejs';

const MAX_SIZE = 20 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const OWNER_PATH = /^(images|videos)\/[a-zA-Z0-9._-]{1,180}$/;
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);

function isAllowedOwnerPath(pathname) {
  if (!OWNER_PATH.test(pathname)) return false;
  const [folder, filename] = pathname.split('/');
  const extension = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  return folder === 'images'
    ? IMAGE_EXTENSIONS.has(extension)
    : VIDEO_EXTENSIONS.has(extension);
}

export async function POST(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  if (!isServerless()) {
    return NextResponse.json({ error: 'Direct Blob uploads are only enabled on Vercel.' }, { status: 400 });
  }
  if (!isDurable()) {
    return NextResponse.json({ error: 'Owner Portal media requires a configured durable database.' }, { status: 503 });
  }
  if (!process.env.AUTH_PASSWORD) {
    return NextResponse.json({ error: 'Private media links require studio authentication to be configured.' }, { status: 503 });
  }
  if (!blobConfigured() || !process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: 'Private Vercel Blob storage is not configured for direct uploads.' }, { status: 503 });
  }

  try {
    const body = await request.json();
    if (body?.type !== 'blob.generate-client-token' || !isAllowedOwnerPath(body?.payload?.pathname || '')) {
      return NextResponse.json({ error: 'Invalid Owner Portal upload path.' }, { status: 400 });
    }

    const result = await handleUpload({
      request,
      body,
      token: process.env.BLOB_READ_WRITE_TOKEN,
      onBeforeGenerateToken: async (pathname) => {
        if (!isAllowedOwnerPath(pathname)) {
          throw new Error('Only Owner Portal image and video paths are allowed.');
        }
        return {
          addRandomSuffix: true,
          allowOverwrite: false,
          allowedContentTypes: pathname.startsWith('images/') ? IMAGE_TYPES : VIDEO_TYPES,
          maximumSizeInBytes: MAX_SIZE,
          validUntil: Date.now() + 15 * 60 * 1000,
        };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: `Unable to authorize direct upload: ${error.message}` }, { status: 400 });
  }
}
