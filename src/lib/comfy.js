import fs from 'fs';
import path from 'path';
import { CONFIG } from './config.js';

const WORKFLOW_DIR = path.join(process.cwd(), 'workflows');

const NUMERIC_KEYS = new Set([
  'seed', 'steps', 'cfg', 'width', 'height', 'length', 'duration',
  'batch_size', 'denoise', 'guidance', 'frame_rate', 'crf', 'seconds',
]);

const isFluxDev = (ckpt) => /flux[^\s]*dev|dev[^\s]*fp8/i.test(String(ckpt || ''));
const isSdxlFamily = (ckpt) => /sdxl|realvis|juggernaut|sd1|sd15|\bxl\b/i.test(String(ckpt || ''));

export function loadWorkflow(mode, preset, ckpt) {
  let file;
  if (mode === 'image') {
    if (preset === 'ref') file = 'image-ref-sdxl.json';
    else if (preset === 'flux2') file = 'image-flux2.json';
    else {
      // THE PRESET AND THE CHECKPOINT MUST AGREE, or the sampler settings belong
      // to a different model. Measured 2026-10-16: the studio default preset is
      // 'flux' (4 steps, cfg 1.0) while IMAGE_CHECKPOINT is RealVisXL, an SDXL
      // model that wants cfg 7 / 28 steps - so the mismatch did not throw, it
      // silently produced a worse image. The checkpoint is the fact; the preset
      // is a guess, so the checkpoint wins and the change is announced.
      const sdxl = isSdxlFamily(ckpt);
      if (sdxl && preset !== 'sd') {
        file = 'image-sd.json';
        console.warn(
          `[comfy] CHECKPOINT/PRESET MISMATCH: preset "${preset}" was requested but checkpoint "${ckpt}" is an SDXL model, so the SD sampler settings (cfg 7, 28 steps) were used instead. A 4-step cfg-1.0 FLUX graph on an SDXL checkpoint renders badly.`
        );
      } else if (isFluxDev(ckpt) && preset === 'flux') {
        file = 'image-flux-dev.json';
      } else {
        file = preset === 'sd' ? 'image-sd.json' : 'image-flux.json';
      }
    }
  }
  else if (mode === 'poster') file = 'poster.json';
  else if (mode === 'custom') throw new Error('Custom workflows are sent from the client, not loaded from disk.');
  else file = `${mode}.json`;

  const p = path.join(WORKFLOW_DIR, file);
  if (!fs.existsSync(p)) {
    throw new Error(`Workflow file not found: workflows/${file}. Create it by exporting a workflow from ComfyUI in "Save (API Format)".`);
  }
  const parsed = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  // Strip documentation keys (e.g. "_comment"). ComfyUI validates the payload
  // strictly, and a note that is helpful in the repo becomes a rejection in the
  // queue if it is sent along.
  for (const key of Object.keys(parsed)) {
    if (!parsed[key] || typeof parsed[key] !== 'object' || !parsed[key].class_type) delete parsed[key];
  }
  return parsed;
}

async function fetchJson(url, timeoutMs = 30000, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = new Headers(options.headers || {});
    const token = process.env.COMFYUI_URL_USER?.trim();
    const comfyHost = new URL(CONFIG.comfyUrl).hostname.toLowerCase();
    if (comfyHost === 'comfyui.pctechguyonline.com' && !token) {
      throw new Error('COMFYUI_URL_USER is required for the authenticated ComfyUI service.');
    }
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(url, { ...options, headers, signal: controller.signal });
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
const isCkptNode = (ct) => ct.includes('Checkpoint') || ct.includes('ModelLoader') || (ct.includes('Loader') && !ct.includes('CLIPLoader') && !ct.includes('VAELoader') && !ct.includes('UNETLoader') && !ct.includes('ControlNet'));

export function injectWorkflow(wf, overrides) {
  replacePlaceholders(wf, overrides);

  const nodes = Object.values(wf).filter((n) => n && typeof n === 'object' && n.class_type);
  let positiveDone = overrides.injectPrompt === false;
  let loadImageCount = 0;

  for (const n of nodes) {
    const ct = n.class_type || '';
    if (isSampler(ct)) {
      if (overrides.seed !== undefined && typeof n.inputs.seed === 'number') n.inputs.seed = overrides.seed;
      if (overrides.steps && typeof n.inputs.steps === 'number') n.inputs.steps = overrides.steps;
      if (overrides.cfg && typeof n.inputs.cfg === 'number') n.inputs.cfg = overrides.cfg;
    }
    if (ct.includes('Guidance') && n.inputs.guidance !== undefined && overrides.guidance && typeof n.inputs.guidance === 'string') {
      n.inputs.guidance = Number(overrides.guidance);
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
    if (ct === 'LoadImage' && typeof n.inputs.image === 'string') {
      // First LoadImage = primary reference (case/build anchor); subsequent
      // LoadImages = secondary references (e.g. the exact GPU in the parts list),
      // so Klein composites the true product instead of inventing an interior.
      const img = loadImageCount === 0 ? overrides.refImage : overrides.refImage2 || overrides.refImage;
      if (img) n.inputs.image = img;
      loadImageCount++;
    }
    if (ct === 'ControlNetLoader' && typeof n.inputs.control_net_name === 'string') {
      n.inputs.control_net_name = overrides.controlnet || 'controlnet-canny-sdxl-1.0.safetensors';
    }
    if (ct === 'ControlNetApplyAdvanced') {
      n.inputs.strength = overrides.cnStrength !== undefined ? Number(overrides.cnStrength) : 0.75;
    }
    if (ct === 'ControlNetApply') {
      n.inputs.strength = overrides.cnStrength !== undefined ? Number(overrides.cnStrength) : 0.75;
    }
    if (ct === 'IPAdapter' && overrides.ipWeight !== undefined) {
      if (typeof n.inputs.weight === 'string') n.inputs.weight = String(overrides.ipWeight);
      else if (typeof n.inputs.weight === 'number') n.inputs.weight = Number(overrides.ipWeight) || 0.85;
    }
  }

  return wf;
}

/**
 * Push a local image into ComfyUI's input directory so a LoadImage node can use
 * it. Storyboard scenes are generated one at a time from a user's attached
 * image, so the file has to be copied across to the ComfyUI host first.
 * Node 18+ has global FormData/Blob, so no multipart dependency is needed.
 */
export async function uploadImageToComfy(absPath, name) {
  if (!fs.existsSync(absPath)) throw new Error(`ComfyUI upload failed: ${absPath} does not exist.`);
  const buf = fs.readFileSync(absPath);
  const form = new FormData();
  form.append('image', new Blob([buf]), name);
  form.append('overwrite', 'true');
  const headers = new Headers();
  const token = process.env.COMFYUI_URL_USER?.trim();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${CONFIG.comfyUrl}/upload/image`, {
    method: 'POST',
    body: form,
    headers,
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`ComfyUI rejected the image upload (HTTP ${res.status}).`);
  const json = await res.json();
  if (!json?.name) throw new Error('ComfyUI image upload returned no filename.');
  return json.subfolder ? `${json.subfolder}/${json.name}` : json.name;
}
