import fs from 'fs';
import path from 'path';
import { CONFIG } from './config';

const WORKFLOW_DIR = path.join(process.cwd(), 'workflows');

const NUMERIC_KEYS = new Set([
  'seed', 'steps', 'cfg', 'width', 'height', 'length', 'duration',
  'batch_size', 'denoise', 'guidance', 'frame_rate', 'crf', 'seconds',
]);

export function loadWorkflow(mode, preset) {
  let file;
  if (mode === 'image') file = preset === 'sd' ? 'image-sd.json' : 'image-flux.json';
  else if (mode === 'poster') file = 'poster.json';
  else if (mode === 'custom') throw new Error('Custom workflows are sent from the client, not loaded from disk.');
  else file = `${mode}.json`;

  const p = path.join(WORKFLOW_DIR, file);
  if (!fs.existsSync(p)) {
    throw new Error(`Workflow file not found: workflows/${file}. Create it by exporting a workflow from ComfyUI in "Save (API Format)".`);
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

async function fetchJson(url, timeoutMs = 30000, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) throw new Error(`ComfyUI HTTP ${res.status}`);
    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function queueWorkflow(workflow, clientId) {
  try {
    return await fetchJson(
      `${CONFIG.comfyUrl}/prompt`,
      60000,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: workflow, client_id: clientId }),
      }
    );
  } catch (e) {
    return { error: { message: e.message } };
  }
}

export async function getHistory(promptId) {
  return fetchJson(`${CONFIG.comfyUrl}/history/${encodeURIComponent(promptId)}`, 30000);
}

const AUDIO_EXT = ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'aiff'];
const VIDEO_EXT = ['mp4', 'webm', 'mov', 'mkv', 'gif', 'm4v', 'avi', 'ts', 'mpg'];

export function extractFiles(entry) {
  const files = [];
  const outputs = entry?.outputs || {};
  for (const nodeId of Object.keys(outputs)) {
    const out = outputs[nodeId] || {};
    for (const key of ['images', 'gifs', 'video', 'videos', 'audio', 'audios', 'files']) {
      const arr = out[key];
      if (!Array.isArray(arr)) continue;
      for (const f of arr) {
        if (!f || !f.filename) continue;
        const ext = String(f.filename).split('.').pop().toLowerCase();
        const kind = AUDIO_EXT.includes(ext) ? 'audio' : VIDEO_EXT.includes(ext) ? 'video' : 'image';
        files.push({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output', kind });
      }
    }
  }
  return files;
}

function replacePlaceholders(value, overrides, key = '') {
  if (typeof value === 'string') {
    if (!value.includes('{{')) return value;
    let out = value.replace(/\{\{(\w+)\}\}/g, (m, k) =>
      overrides[k] !== undefined ? String(overrides[k]) : m
    );
    if (NUMERIC_KEYS.has(key)) {
      const n = Number(out);
      if (Number.isFinite(n)) out = n;
    }
    return out;
  }
  if (Array.isArray(value)) return value.map((x) => (x && typeof x === 'object' ? replacePlaceholders(x, overrides, key) : x));
  if (value && typeof value === 'object') {
    for (const k of Object.keys(value)) value[k] = replacePlaceholders(value[k], overrides, k);
    return value;
  }
  return value;
}

const isSampler = (ct) => ct.includes('Sampler');
const isTextEncode = (ct) => ct.includes('TextEncode') || ct.includes('EncodeText');
const isLatent = (ct) => ct.includes('Latent');
const isCkptNode = (ct) => ct.includes('Checkpoint') || ct.includes('ModelLoader') || ct.includes('Loader');

export function injectWorkflow(wf, overrides) {
  replacePlaceholders(wf, overrides);

  const nodes = Object.values(wf).filter((n) => n && typeof n === 'object' && n.class_type);
  let positiveDone = overrides.injectPrompt === false;

  for (const n of nodes) {
    const ct = n.class_type || '';
    if (isSampler(ct)) {
      if (overrides.seed !== undefined && typeof n.inputs.seed === 'number') n.inputs.seed = overrides.seed;
      if (overrides.steps && typeof n.inputs.steps === 'number') n.inputs.steps = overrides.steps;
      if (overrides.cfg && typeof n.inputs.cfg === 'number') n.inputs.cfg = overrides.cfg;
    }
    if (isTextEncode(ct)) {
      if (n.inputs.positive_prompt !== undefined) {
        n.inputs.positive_prompt = overrides.prompt;
        n.inputs.negative_prompt = overrides.negative ?? '';
      } else if (typeof n.inputs.tags === 'string') {
        if (!positiveDone) {
          n.inputs.tags = overrides.prompt;
          n.inputs.lyrics = overrides.lyrics ?? '';
          positiveDone = true;
        }
      } else if (typeof n.inputs.text === 'string') {
        if (!positiveDone) {
          n.inputs.text = overrides.prompt;
          positiveDone = true;
        }
      }
    }
    if (isLatent(ct)) {
      if (overrides.width && typeof n.inputs.width === 'number') n.inputs.width = overrides.width;
      if (overrides.height && typeof n.inputs.height === 'number') n.inputs.height = overrides.height;
      if (overrides.length && typeof n.inputs.length === 'number') n.inputs.length = overrides.length;
      if (overrides.duration && typeof n.inputs.length === 'number') n.inputs.length = Math.round(overrides.duration * 16);
    }
    if (isCkptNode(ct) && overrides.ckpt && typeof n.inputs.ckpt_name === 'string') n.inputs.ckpt_name = overrides.ckpt;
    if (isCkptNode(ct) && overrides.ckpt && typeof n.inputs.unet_name === 'string') n.inputs.unet_name = overrides.ckpt;
    if (isCkptNode(ct) && overrides.vae && typeof n.inputs.vae_name === 'string') n.inputs.vae_name = overrides.vae;
  }

  return wf;
}
