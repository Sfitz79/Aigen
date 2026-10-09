import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, generatedDir, ensureDir } from './config.js';
import { removeBackground as prRemoveBackground, editImageV2 } from './photoroom.js';

const OUT_DIR = generatedDir();
// Guarded + safe at import: a bare mkdirSync here threw on Vercel's read-only
// /var/task and poisoned every route importing this module.
ensureDir(OUT_DIR);

function saveOutput(buf, prefix = 'edit') {
  const id = crypto.randomBytes(6).toString('hex');
  const file = `${prefix}-${id}.png`;
  fs.writeFileSync(path.join(OUT_DIR, file), buf);
  return { url: `/generated/${file}`, path: path.join(OUT_DIR, file) };
}

export async function removeBackground(imageUrl) {
  return prRemoveBackground(imageUrl);
}

export async function editBackground(imageUrl, backgroundPrompt) {
  if (!CONFIG.photoroomApiKey) throw new Error('PHOTOROOM_API_KEY is not set in .env.local.');
  const q = new URLSearchParams({
    imageUrl,
    removeBackground: 'true',
    background: backgroundPrompt || 'transparent',
  });
  const res = await fetch(`https://image-api.photoroom.com/v2/edit?${q}`, {
    headers: { 'x-api-key': CONFIG.photoroomApiKey },
  });
  if (!res.ok) {
    let msg = '';
    try { msg = JSON.parse(await res.text())?.error?.message || ''; } catch {}
    throw new Error(`Photoroom edit failed (HTTP ${res.status}): ${msg}`);
  }
  return saveOutput(Buffer.from(await res.arrayBuffer()), 'bgedit');
}

export async function generateBackground(fgImageUrl, prompt) {
  if (!CONFIG.photoroomApiKey) throw new Error('PHOTOROOM_API_KEY is not set in .env.local.');
  const q = new URLSearchParams({
    imageUrl: fgImageUrl,
    removeBackground: 'true',
    background: prompt || 'professional studio background',
  });
  const res = await fetch(`https://image-api.photoroom.com/v2/edit?${q}`, {
    headers: { 'x-api-key': CONFIG.photoroomApiKey },
  });
  if (!res.ok) {
    let msg = '';
    try { msg = JSON.parse(await res.text())?.error?.message || ''; } catch {}
    throw new Error(`Photoroom background generation failed (HTTP ${res.status}): ${msg}`);
  }
  return saveOutput(Buffer.from(await res.arrayBuffer()), 'ai-bg');
}

export async function imageToImage(imageUrl, prompt, params = {}) {
  if (!CONFIG.photoroomApiKey) throw new Error('PHOTOROOM_API_KEY is not set in .env.local.');
  const q = new URLSearchParams({
    imageUrl,
    ...params,
  });
  if (prompt) q.set('prompt', prompt);
  const res = await fetch(`https://image-api.photoroom.com/v2/edit?${q}`, {
    headers: { 'x-api-key': CONFIG.photoroomApiKey },
  });
  if (!res.ok) {
    let msg = '';
    try { msg = JSON.parse(await res.text())?.error?.message || ''; } catch {}
    throw new Error(`Photoroom image edit failed (HTTP ${res.status}): ${msg}`);
  }
  return saveOutput(Buffer.from(await res.arrayBuffer()), 'imgedit');
}
