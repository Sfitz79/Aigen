import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { sanitizeFilename } from '@/lib/apiUtils';

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', m4v: 'video/x-m4v', avi: 'video/x-msvideo',
  wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', opus: 'audio/ogg',
};

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const rawFilename = searchParams.get('filename');
  const rawSubfolder = searchParams.get('subfolder') || '';
  const type = searchParams.get('type') || 'output';
  const download = searchParams.get('download');

  if (!rawFilename) return NextResponse.json({ error: 'Missing filename' }, { status: 400 });

  const filename = sanitizeFilename(rawFilename);
  const subfolder = sanitizeFilename(rawSubfolder);
  if (!filename || filename !== rawFilename.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 255)) {
    return NextResponse.json({ error: 'Invalid filename' }, { status: 400 });
  }

  const target = `${CONFIG.comfyUrl}/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder)}&type=${encodeURIComponent(type)}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    let res;
    try {
      res = await fetch(target, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) return NextResponse.json({ error: 'ComfyUI asset not found' }, { status: 404 });

    const buf = Buffer.from(await res.arrayBuffer());
    const ext = filename.split('.').pop().toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Disposition': download ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`,
    };
    return new NextResponse(buf, { headers });
  } catch (error) {
    return NextResponse.json({ error: 'ComfyUI unreachable: ' + error.message }, { status: 502 });
  }
}
