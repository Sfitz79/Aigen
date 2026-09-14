import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

const KIND = {
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', bmp: 'image',
  mp4: 'video', webm: 'video', mov: 'video', mkv: 'video', m4v: 'video',
  wav: 'audio', mp3: 'audio', flac: 'audio', ogg: 'audio', m4a: 'audio', aac: 'audio', opus: 'audio',
};

function readMeta(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'metadata.json'), 'utf8')); } catch { return {}; }
}

export async function GET() {
  const dir = path.join(process.cwd(), 'public', 'generated');
  let items = [];
  try {
    const meta = readMeta(dir);
    items = fs.readdirSync(dir)
      .filter((f) => {
        try { return fs.statSync(path.join(dir, f)).isFile(); } catch { return false; }
      })
      .map((name) => {
        const st = fs.statSync(path.join(dir, name));
        const ext = name.split('.').pop().toLowerCase();
        const m = meta[name] || {};
        return { name, url: `/generated/${encodeURIComponent(name)}`, kind: KIND[ext] || 'file', size: st.size, mtime: st.mtimeMs, prompt: m.prompt || '', caption: m.prompt || name };
      })
      .filter((i) => i.size > 0)
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 300);
  } catch {}
  return NextResponse.json({ items });
}
