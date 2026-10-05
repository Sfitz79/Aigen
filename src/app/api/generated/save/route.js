import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '@/lib/config';
import { readRuntimeJson, writeRuntimeJson, writableDir } from '@/lib/runtimeStore';

/*
 * Saved ComfyUI output. Both writes used to target public/generated/, which is
 * READ-ONLY on Vercel, so this route could only ever work locally.
 *
 * The metadata write was the worse of the two: it sat inside `try { ... } catch {}`,
 * so EROFS was swallowed and the route answered `{ url, name }` as though the
 * prompt had been recorded. A silent catch that turns a failure into a success is
 * the single most expensive shape of bug in this codebase.
 */
const META_PARTS = ['public', 'generated', 'metadata.json'];
function readMeta() { return readRuntimeJson(META_PARTS, {}) || {}; }
function writeMeta(meta) { writeRuntimeJson(META_PARTS, meta); }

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
    // writableDir mirrors to /tmp on Vercel instead of the read-only bundle.
    const dir = writableDir('public', 'generated');
    fs.writeFileSync(path.join(dir, outName), buf);

    if (prompt) {
      const meta = readMeta();
      meta[outName] = { prompt: String(prompt).slice(0, 500), createdAt: Date.now() };
      // No longer swallowed. If the prompt cannot be recorded the Boss should be
      // told, because "saved" with a silently missing prompt loses the provenance
      // of every generated asset - which is what makes a rebuild reproducible.
      try {
        writeMeta(meta);
      } catch (err) {
        return NextResponse.json(
          { error: `File saved but its prompt metadata could not be written: ${String(err?.message || err).slice(0, 160)}` },
          { status: 500 },
        );
      }
    }

    return NextResponse.json({ url: `/generated/${encodeURIComponent(outName)}`, name: outName });
  } catch (error) {
    return NextResponse.json({ error: 'ComfyUI unreachable: ' + error.message }, { status: 502 });
  }
}
