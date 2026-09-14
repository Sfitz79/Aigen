import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
};

export async function GET(request, { params }) {
  const { path: pathSegs } = await params;
  const segs = Array.isArray(pathSegs) ? pathSegs : pathSegs ? [pathSegs] : [];
  const root = path.resolve(process.cwd(), 'public', 'builder');
  let file = segs.length ? path.resolve(root, ...segs) : path.join(root, 'index.html');

  if (!(file === root || file.startsWith(root + path.sep))) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(file, 'index.html');
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    return new NextResponse('Not found', { status: 404 });
  }

  const data = fs.readFileSync(file);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  return new NextResponse(data, {
    status: 200,
    headers: { 'Content-Type': type, 'Cache-Control': 'no-cache, must-revalidate' },
  });
}
