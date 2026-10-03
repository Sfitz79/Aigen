import { NextResponse } from 'next/server';
import { writeFile } from 'fs/promises';
import path from 'path';
import { writableDir, isServerless } from '@/lib/runtimeStore.js';

const MAX_SIZE = 20 * 1024 * 1024;
const ALLOWED = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
  'application/pdf',
  'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm',
  'video/mp4', 'video/webm', 'video/quicktime',
  'text/plain', 'text/csv', 'text/markdown',
]);

export async function POST(request) {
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
      const ext = path.extname(file.name) || '.bin';
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filename = `${Date.now()}-${safe}`;
      const dest = path.join(UPLOAD_DIR, filename);
      const buf = Buffer.from(await file.arrayBuffer());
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
    return NextResponse.json({ error: `Upload failed: ${error.message}` }, { status: 500 });
  }
}
