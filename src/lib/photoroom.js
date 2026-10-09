import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, generatedDir, ensureDir } from './config.js';

const OUT_DIR = generatedDir();
// Guarded: a bare mkdirSync at import threw on Vercel's read-only /var/task.
ensureDir(OUT_DIR);

export function hasPhotoroomKey() {
  return !!CONFIG.photoroomApiKey;
}

async function fetchAsBuffer(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Image fetch failed (HTTP ${res.status}): ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

export async function removeBackground(imageUrl) {
  if (!CONFIG.photoroomApiKey) throw new Error('PHOTOROOM_API_KEY is not set in .env.local.');
  const buf = await fetchAsBuffer(imageUrl);

  const form = new FormData();
  form.append('image_file', new Blob([buf]), 'input.png');
  form.append('format', 'png');

  const res = await fetch('https://sdk.photoroom.com/v1/segment', {
    method: 'POST',
    headers: { 'x-api-key': CONFIG.photoroomApiKey },
    body: form,
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = JSON.parse(await res.text())?.detail || '';
    } catch {}
    throw new Error(`Photoroom segment failed (HTTP ${res.status}): ${detail}`);
  }
  const outBuf = Buffer.from(await res.arrayBuffer());
  const id = crypto.randomBytes(6).toString('hex');
  const file = `bgrm-${id}.png`;
  fs.writeFileSync(path.join(OUT_DIR, file), outBuf);
  return { url: `/generated/${file}`, path: path.join(OUT_DIR, file) };
}

export async function editImageV2(imageUrl, params = {}) {
  if (!CONFIG.photoroomApiKey) throw new Error('PHOTOROOM_API_KEY is not set in .env.local.');
  const q = new URLSearchParams({ imageUrl, removeBackground: 'true', ...params });
  const res = await fetch(`https://image-api.photoroom.com/v2/edit?${q}`, {
    headers: { 'x-api-key': CONFIG.photoroomApiKey },
  });
  if (!res.ok) {
    let msg = '';
    try {
      msg = JSON.parse(await res.text())?.error?.message || '';
    } catch {}
    throw new Error(`Photoroom edit failed (HTTP ${res.status}): ${msg}`);
  }
  const outBuf = Buffer.from(await res.arrayBuffer());
  const id = crypto.randomBytes(6).toString('hex');
  const file = `edit-${id}.png`;
  fs.writeFileSync(path.join(OUT_DIR, file), outBuf);
  return { url: `/generated/${file}`, path: path.join(OUT_DIR, file) };
}
