import { NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const dynamic = 'force-dynamic';

const TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

export async function GET(req) {
  const raw = String(new URL(req.url).searchParams.get('f') || '');
  const name = path.basename(raw);
  if (!name || !/^[\w[\].-]+\.\w+$/i.test(name) || !/[a-z0-9]/i.test(name)) {
    return new NextResponse('invalid file name', { status: 400 });
  }
  const file = path.join(process.cwd(), 'public', 'generated', name);
  try {
    const buf = await readFile(file);
    const type = TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' },
    });
  } catch {
    return new NextResponse('not found', { status: 404 });
  }
}