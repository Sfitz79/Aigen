import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CONFIG, dataDir, generatedDir } from '@/lib/config';
import { getFfmpegPath } from '@/lib/utils';

const execFileAsync = promisify(execFile);
// public/ is part of the read-only bundle on Vercel, so writing here threw
// EROFS and this route could never finalise a video in production. generatedDir()
// already resolves the writable equivalent. NOTE: /tmp is not statically served,
// so the finished file is not addressable at /generated/* on Vercel - that needs
// durable object storage and is a separate open item, but the write no longer
// 500s.
const OUT_DIR = generatedDir();
const META_FILE = path.join(OUT_DIR, 'metadata.json');

function readMeta() { try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch { return {}; } }
function writeMeta(meta) { try { fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2)); } catch {} }

export async function POST(request) {
  try {
    const { filename, subfolder = '', type = 'output', fps = 16, length = 5, prompt = '' } = await request.json();
    if (!filename) return NextResponse.json({ error: 'Missing filename' }, { status: 400 });
    if (typeof filename !== 'string' || /[\\/]/.test(filename)) return NextResponse.json({ error: 'Invalid filename' }, { status: 400 });

    const targetFps = Number(fps) > 0 ? Number(fps) : 16;
    const seconds = Math.max(0.5, Number(length) || 5);

    const target = `${CONFIG.comfyUrl}/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder)}&type=${encodeURIComponent(type)}`;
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
    if (buf.length < 1024) return NextResponse.json({ error: `ComfyUI returned a suspiciously small file (${buf.length} bytes).` }, { status: 400 });

    // .local is vercelignored and /var/task is read-only, so this mkdirSync
    // threw EROFS and 500'd the route on every call in production.
    const workDir = path.join(dataDir(), 'tmp');
    fs.mkdirSync(workDir, { recursive: true });
    const srcPath = path.join(workDir, `vid-${Date.now()}-${path.basename(filename)}`);
    fs.writeFileSync(srcPath, buf);

    const id = crypto.randomBytes(6).toString('hex');
    const outName = `video-${id}.mp4`;
    const outPath = path.join(OUT_DIR, outName);
    fs.mkdirSync(OUT_DIR, { recursive: true });

    const ffmpeg = getFfmpegPath();
    const filter = targetFps === 16 ? null : `fps=${targetFps}`;
    const args = [
      '-y',
      '-i', srcPath,
      ...(filter ? ['-vf', filter] : []),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-r', String(targetFps),
      '-movflags', '+faststart',
      outPath,
    ];
    await execFileAsync(ffmpeg, args, { timeout: 180000, windowsHide: true });

    try { fs.rmSync(srcPath, { force: true }); } catch {}

    if (prompt) {
      const meta = readMeta();
      meta[outName] = { prompt: String(prompt).slice(0, 500), createdAt: Date.now(), meta: { resolution: null, fps: targetFps, length: seconds } };
      writeMeta(meta);
    }

    const size = fs.existsSync(outPath) ? fs.statSync(outPath).size : 0;
    return NextResponse.json({ url: `/generated/${encodeURIComponent(outName)}`, filename: outName, name: outName, kind: 'video', size, fps: targetFps, seconds });
  } catch (error) {
    return NextResponse.json({ error: 'Finalize failed: ' + error.message }, { status: 502 });
  }
}