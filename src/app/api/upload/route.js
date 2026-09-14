import { NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads');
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
    await mkdir(UPLOAD_DIR, { recursive: true });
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
      results.push({ name: file.name, url: `/uploads/${filename}`, type: file.type, size: file.size });
    }
    return NextResponse.json({ files: results });
  } catch (error) {
    return NextResponse.json({ error: `Upload failed: ${error.message}` }, { status: 500 });
  }
}
