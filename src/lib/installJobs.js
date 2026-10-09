import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG } from './config.js';

const INSTALLS = new Map();

export function listInstalls() {
  return [...INSTALLS.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function getInstall(id) {
  return INSTALLS.get(id);
}

const MODEL_FOLDERS = {
  checkpoint: 'checkpoints',
  diffusion: 'diffusion_models',
  unet: 'diffusion_models',
  vae: 'vae',
  clip: 'text_encoders',
  text_encoder: 'text_encoders',
};

export async function installOllama(name) {
  const id = crypto.randomBytes(6).toString('hex');
  const job = { id, type: 'ollama', name, status: 'running', progress: 0, statusText: 'Starting pull…', createdAt: Date.now() };
  INSTALLS.set(id, job);

  const timer = setInterval(() => {
    const j = INSTALLS.get(id);
    if (j && j.status === 'running' && Date.now() - j.lastUpdate > 15000) {
      j.statusText = 'Downloading… (progress updates may pause)';
    }
  }, 10000);

  (async () => {
    try {
      const res = await fetch(`${CONFIG.ollamaUrl}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, stream: true }),
      });
      if (!res.ok) throw new Error(`Ollama pull returned HTTP ${res.status}.`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 1);
          if (!line.trim()) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          const j = INSTALLS.get(id);
          if (!j) return;
          j.lastUpdate = Date.now();
          if (msg.total) j.progress = Math.round((msg.completed / msg.total) * 100);
          j.statusText = msg.status || j.statusText;
          if (msg.error) throw new Error(msg.error);
        }
      }
      const j = INSTALLS.get(id);
      if (j) {
        j.status = 'done';
        j.progress = 100;
        j.statusText = 'Installed';
      }
    } catch (err) {
      const j = INSTALLS.get(id);
      if (j) {
        j.status = 'error';
        j.error = err.message;
      }
    } finally {
      clearInterval(timer);
    }
  })();

  return { id };
}

export async function installComfyModel({ name, url, folder }) {
  const id = crypto.randomBytes(6).toString('hex');
  const job = { id, type: 'comfy', name, status: 'running', progress: 0, statusText: 'Starting download…', createdAt: Date.now() };
  INSTALLS.set(id, job);

  (async () => {
    try {
      const targetFolder = folder || MODEL_FOLDERS[name.split('.')[0].toLowerCase()] || 'checkpoints';
      const dir = path.join(CONFIG.comfyModelsDir, targetFolder);
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, name);

      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
      const total = Number(res.headers.get('content-length')) || 0;
      const reader = res.body.getReader();
      const out = fs.createWriteStream(dest);
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        out.write(Buffer.from(value));
        received += value.length;
        const j = INSTALLS.get(id);
        if (j) {
          j.progress = total ? Math.round((received / total) * 100) : 0;
          j.statusText = total
            ? `${(received / 1048576).toFixed(0)} MB / ${(total / 1048576).toFixed(0)} MB`
            : `${(received / 1048576).toFixed(0)} MB`;
        }
      }
      out.end();
      const j = INSTALLS.get(id);
      if (j) {
        j.status = 'done';
        j.progress = 100;
        j.statusText = `Saved to models/${targetFolder}/${name}`;
      }
    } catch (err) {
      const j = INSTALLS.get(id);
      if (j) {
        j.status = 'error';
        j.error = err.message;
      }
    }
  })();

  return { id };
}
