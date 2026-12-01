import { NextResponse } from 'next/server';
import { writeFile } from 'fs/promises';
import path from 'path';
import { writableDir, isServerless } from '@/lib/runtimeStore.js';
import { requireAuth } from '@/lib/apiUtils.js';
import { blobConfigured, putMedia } from '@/lib/mediaStore.js';
import { createSignedMediaUrl } from '@/lib/mediaLinks.js';
import { isDurable } from '@/lib/store.js';

const MAX_SIZE = 20 * 1024 * 1024;
const MAX_SERVERLESS_UPLOAD_SIZE = 4 * 1024 * 1024;
const ALLOWED = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
  'application/pdf',
  'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm',
  'video/mp4', 'video/webm', 'video/quicktime',
  'text/plain', 'text/csv', 'text/markdown',
]);

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  if (!isServerless()) {
    return NextResponse.json({ directUpload: false, serverUploadMax: MAX_SIZE });
  }

  const unavailable = !isDurable()
    ? 'Owner Portal media requires a configured durable database.'
    : !process.env.AUTH_PASSWORD
      ? 'Private media links require studio authentication to be configured.'
      : !blobConfigured()
        ? 'Private Vercel Blob storage is not configured.'
        : '';

  const directUpload = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
  return NextResponse.json({
    directUpload: !unavailable && directUpload,
    serverUploadMax: directUpload ? MAX_SIZE : MAX_SERVERLESS_UPLOAD_SIZE,
    ...(!unavailable && !directUpload ? {
      notice: 'Large direct uploads need a Vercel Blob read/write token; small files can still use the server upload.',
    } : {}),
    ...(unavailable ? { error: unavailable } : {}),
  });
}

export async function POST(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;
  try {
    const form = await request.formData();
    const files = form.getAll('files');
    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No files provided.' }, { status: 400 });
    }

    // FIXED 2026-10-02. This used to be
    //   const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads');
    // computed at module load. On Vercel process.cwd() is /var/task, which is
    // READ-ONLY, so every upload - including the attach buttons in the Genie and
    // Marketing Master chats - died with
    //   EROFS: read-only file system, mkdir '/var/task/public/uploads'
    // and the route answered 500. That is the whole of the "cannot upload files
    // to Marketing Master or Genie chats" symptom.
    //
    // writableDir() writes to the bundled path locally (so self-hosted and every
    // existing script behave exactly as before) and mirrors to a writable temp
    // dir on Vercel. Same helper, and the same fix, as modelIntel.js and
    // knowledge.js, which carry the identical EROFS history.
    const UPLOAD_DIR = writableDir('public', 'uploads');

    const results = [];
    for (const file of files) {
      if (!(file instanceof File)) continue;
      if (file.size > MAX_SIZE) {
        results.push({ name: file.name, error: `File too large (max ${MAX_SIZE / 1024 / 1024}MB)` });
        continue;
      }
      if (file.type && !ALLOWED.has(file.type)) {
        results.push({ name: file.name, error: `File type not allowed: ${file.type}` });
        continue;
      }
      const ownerMedia = form.get('ownerMedia') === 'true';
      const ownerMediaTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']);
      if (ownerMedia && !ownerMediaTypes.has(file.type)) {
        results.push({ name: file.name, error: 'Owner Portal attachments must be JPEG, PNG, GIF, WebP, MP4, WebM or QuickTime video.' });
        continue;
      }
      if (ownerMedia && isServerless() && !isDurable()) {
        results.push({ name: file.name, error: 'Owner Portal attachments cannot be saved durably because the production database is not configured.' });
        continue;
      }
      if (ownerMedia && isServerless() && !process.env.AUTH_PASSWORD) {
        results.push({ name: file.name, error: 'Private media links cannot be secured because studio authentication is not configured.' });
        continue;
      }
      const buf = Buffer.from(await file.arrayBuffer());
      if (isServerless() && ownerMedia) {
        if (!blobConfigured()) {
          results.push({ name: file.name, error: 'Durable media storage is not configured; this file was not attached.' });
          continue;
        }
        const stored = await putMedia(file.name, buf, file.type);
        const signed = await createSignedMediaUrl({
          pathname: stored.url,
          origin: new URL(request.url).origin,
          route: '/api/public/upload-media',
          authPassword: process.env.AUTH_PASSWORD,
        });
        if (!signed.ok) {
          results.push({ name: file.name, error: signed.error });
          continue;
        }
        results.push({
          name: file.name,
          url: signed.url,
          filename: file.name,
          type: file.type,
          size: file.size,
          stored: 'private-blob',
          expiresAt: signed.expiresAt,
        });
        continue;
      }
      const ext = path.extname(file.name) || '.bin';
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filename = `${Date.now()}-${safe}`;
      const dest = path.join(UPLOAD_DIR, filename);
      await writeFile(dest, buf);

      // On Vercel the file lands in the runtime mirror, which Next.js does NOT
      // serve statically. So the URL must be handed back for the server to read
      // rather than advertised as a public asset. Say which it is, so the client
      // does not render a link that 404s.
      const servedStatically = !isServerless();
      results.push({
        name: file.name,
        url: servedStatically ? `/uploads/${filename}` : null,
        filename,
        type: file.type,
        size: file.size,
        stored: servedStatically ? 'public' : 'runtime',
      });
    }

    // Surface a write failure per file instead of pretending every upload worked.
    const failed = results.filter((r) => r.error);
    const okCount = results.length - failed.length;
    return NextResponse.json(
      { files: results, saved: okCount, failed: failed.length },
      { status: okCount > 0 ? 200 : 400 },
    );
  } catch (error) {
    console.error('[upload] failed:', error);
    return NextResponse.json({ error: 'Upload failed. See server logs for details.' }, { status: 500 });
  }
}
