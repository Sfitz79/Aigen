import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '@/lib/config';

const META_FILE = path.join(process.cwd(), 'public', 'generated', 'metadata.json');
function readMeta() { try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch { return {}; } }
function writeMeta(meta) { try { fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2)); } catch {} }

export async function POST(request) {
  let filename, subfolder = '', type = 'output', prompt = '';
  try {
    ({ filename, subfolder = '', type = 'output', prompt = '' } = await request.json());
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!filename) return NextResponse.json({ error: 'Missing filename' }, { status: 400 });
  if (typeof filename !== 'string' || /[\\/]/.test(filename)) return NextResponse.json({ error: 'Invalid filename' }, { status: 400 });

  const target = `${CONFIG.comfyUrl}/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder)}&type=${encodeURIComponent(type)}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    let res;
    try {
      res = await fetch(target, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) return NextResponse.json({ error: 'ComfyUI asset not found' }, { status: 404 });

    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) return NextResponse.json({ error: 'Empty file' }, { status: 400 });

    const ext = (filename.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/gi, '');
    const outName = `genie-${Date.now()}-${path.basename(filename)}`;
    const dir = path.join(process.cwd(), 'public', 'generated');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, outName), buf);

    if (prompt) {
      const meta = readMeta();
      meta[outName] = { prompt: String(prompt).slice(0, 500), createdAt: Date.now() };
      writeMeta(meta);
    }

    return NextResponse.json({ url: `/generated/${encodeURIComponent(outName)}`, name: outName });
  } catch (error) {
    return NextResponse.json({ error: 'ComfyUI unreachable: ' + error.message }, { status: 502 });
  }
}
