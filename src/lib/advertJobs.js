import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, generatedDir, ensureDir } from './config.js';
import { loadWorkflow, injectWorkflow, queueWorkflow, getHistory, extractFiles } from './comfy.js';
import { muxAdvert } from './mux.js';
import { synthText, ttsProvider } from './tts.js';
import { generateText } from './llm.js';
import { brandProofContext } from './brandProof.js';
import { composePcAdvertVisual } from './advertVisual.js';

const OUT_DIR = generatedDir();
const HISTORY_FILE = path.join(process.cwd(), 'public', 'adverts', 'history.json');
ensureDir(OUT_DIR);

const META_FILE = path.join(OUT_DIR, 'metadata.json');
function readMeta() { try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } }
function writeMeta(meta) { try { fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2)); } catch {} }
function saveAssetMeta(filename, prompt, extra = {}) {
  const meta = readMeta();
  meta[filename] = { prompt: String(prompt || '').slice(0, 500), createdAt: Date.now(), ...extra };
  writeMeta(meta);
}

function recordHistory(job) {
  try {
    fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
    let hist = [];
    try { hist = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8').replace(/^\uFEFF/, '')); if (!Array.isArray(hist)) hist = []; } catch {}
    hist = hist.filter((h) => h.id !== job.id);
    hist.unshift({
      id: job.id,
      createdAt: new Date().toISOString(),
      inputs: job.inputs || {},
      script: job.script || '',
      videoPrompt: job.inputs?.videoPrompt || job.inputs?.prompt || '',
      result: job.result || null,
      error: job.error || '',
      status: job.stageStatus,
    });
    hist = hist.slice(0, 200);
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(hist, null, 2), 'utf8');
  } catch {}
}

const JOBS = new Map();
const JOBS_FILE = path.join(process.cwd(), 'public', 'adverts', 'jobs.json');

function persistJobs() {
  try {
    const data = {};
    for (const [id, job] of JOBS) {
      data[id] = { ...job, stages: { ...job.stages } };
    }
    fs.mkdirSync(path.dirname(JOBS_FILE), { recursive: true });
    fs.writeFileSync(JOBS_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch {}
}

function loadPersistedJobs() {
  try {
    const data = JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8').replace(/^\uFEFF/, ''));
    for (const [id, job] of Object.entries(data)) {
      if (job.stageStatus === 'running') {
        job.stageStatus = 'error';
        job.error = 'Server restarted during generation.';
      }
      JOBS.set(id, job);
    }
  } catch {}
}

loadPersistedJobs();

const PIPELINE_STAGES = ['script', 'video', 'music', 'voice', 'mux', 'done'];

function makeJob() {
  return {
    id: crypto.randomBytes(6).toString('hex'),
    stage: 'script',
    stageStatus: 'pending',
    stages: {
      script: { status: 'pending', label: 'Script' },
      video: { status: 'pending', label: 'Video' },
      music: { status: 'pending', label: 'Music' },
      voice: { status: 'pending', label: 'Voice' },
      mux: { status: 'pending', label: 'Render MP4' },
    },
    progress: 0,
    error: '',
    result: null,
    cancelled: false,
    createdAt: Date.now(),
    inputs: {},
  };
}

export function createAdvertJob() {
  const job = makeJob();
  JOBS.set(job.id, job);
  persistJobs();
  return job;
}

export function getAdvertJob(id) {
  return JOBS.get(id);
}

export function cancelAdvertJob(id) {
  const job = JOBS.get(id);
  if (job) job.cancelled = true;
  return !!job;
}

function setStage(job, stage, status, extra = {}) {
  job.stage = stage;
  job.stageStatus = status;
  job.stages[stage] = { ...job.stages[stage], status, ...extra };
}

function downloadComfyFile(file, destName, prompt = '') {
  const params = new URLSearchParams({
    filename: file.filename,
    subfolder: file.subfolder || '',
    type: file.type || 'output',
  });
  return fetch(`${CONFIG.comfyUrl}/view?${params}`, { signal: AbortSignal.timeout(120000) }).then(async (res) => {
    if (!res.ok) throw new Error(`ComfyUI file fetch failed (${res.status}) for ${file.filename}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024) throw new Error(`ComfyUI returned a suspiciously small file (${buf.length} bytes) for ${file.filename}. The generation may have failed.`);
    const dest = path.join(OUT_DIR, destName);
    fs.writeFileSync(dest, buf);
    if (prompt) saveAssetMeta(destName, prompt, { job: 'advert' });
    return dest;
  });
}

async function waitForPrompt(job, promptId, kind, timeoutMs = 900000) {
  const start = Date.now();
  let quiet = 0;
  while (!job.cancelled && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 2500));
    let history;
    try {
      history = await getHistory(promptId);
    } catch {
      if (++quiet > 40) throw new Error(`Lost connection to ComfyUI while generating ${kind}.`);
      continue;
    }
    quiet = 0;
    const entry = history?.[promptId];
    if (!entry) continue;
    const status = entry.status || {};
    if (status.status_str === 'error') {
      const msg = (status.messages || []).map((m) => m?.[1]?.message).filter(Boolean).join('; ');
      throw new Error(msg || `ComfyUI failed while generating ${kind}.`);
    }
    if (status.completed || status.status_str === 'success') {
      const files = extractFiles(entry).filter((f) => f.kind === kind);
      if (files.length) return files;
      throw new Error(`No ${kind} file was produced by ComfyUI.`);
    }
  }
  if (job.cancelled) throw new Error('cancelled');
  throw new Error(`Timed out after ${Math.round(timeoutMs / 60000)} min while ComfyUI generated the ${kind}. The prompt may be stuck in the ComfyUI queue — check ComfyUI before retrying.`);
}

async function generateScript(job, prompt) {
  const brandRef = brandProofContext();
  const realismNote = /pc|gaming|build|rig|computer|desktop|case|gpu|graphics card/i.test(prompt)
    ? ' This is for a REAL photo-realistic custom PC build — keep the script grounded, honest, and enthusiastic like a proper UK PC builder. No sci-fi, futuristic or fictional claims.'
    : '';
  const script = await generateText({
    system: `You are a senior marketing manager for pctechguyonline.com, a UK custom gaming PC builder. Write a 20-25 word advert script (voiceover) in the brand's natural voice. UK English. Sound like a real enthusiast. ${brandRef}`,
    prompt: `Write a short spoken-script voiceover for this advert: ${prompt}${realismNote}`,
    temperature: 0.8,
    maxTokens: 200,
  });
  return (script || '').trim();
}

async function runVideoStage(job, input) {
  const wf = loadWorkflow('video', null);
  const [w, h] = (input.size || '832x480').split('x').map(Number);
  const referenceNote = input.referenceImage
    ? ` Use the supplied generated product reference image for visual continuity. Keep the PC appearance, case shape, component layout and branding consistent with that reference.`
    : '';
  // Hardened photo-realistic advert prompt (mandate: no fictional/futuristic renders).
  const visual = composePcAdvertVisual({
    type: 'video',
    customPrompt: input.videoPrompt || input.prompt,
    caseName: input.caseName || '',
    gpu: input.gpu || '',
    scene: input.scene || '',
  });
  const prompt = `${visual.prompt}${referenceNote}`;
  injectWorkflow(wf, {
    prompt,
    negative: visual.negative || '',
    seed: Math.floor(Math.random() * 2 ** 31),
    ckpt: input.videoCkpt || CONFIG.videoCkpt,
    vae: CONFIG.videoVae,
    steps: Number(input.steps) || 25,
    length: Number(input.length) || 33,
    width: w,
    height: h,
    cfg: 5.0,
  });
  const data = await queueWorkflow(wf, 'aigen-advert-' + job.id);
  if (data.error) throw new Error('Video workflow rejected: ' + JSON.stringify(data.error).slice(0, 300));
  const files = await waitForPrompt(job, data.prompt_id, 'video', 900000);
  const videoFile = files[0];
  return { path: await downloadComfyFile(videoFile, `advert-${job.id}-video.webm`, prompt), ext: 'webm' };
}

async function runMusicStage(job, input) {
  const wf = loadWorkflow('audio', null);
  injectWorkflow(wf, {
    prompt: input.musicPrompt || 'epic cinematic tech music, futuristic synths, driving drums, professional production',
    lyrics: '',
    seed: Math.floor(Math.random() * 2 ** 31),
    ckpt: input.audioCkpt || CONFIG.audioCkpt,
    duration: Number(input.musicDuration) || 10,
    steps: 20,
    cfg: 4.5,
  });
  const data = await queueWorkflow(wf, 'aigen-advert-' + job.id);
  if (data.error) throw new Error('Music workflow rejected: ' + JSON.stringify(data.error).slice(0, 300));
  const files = await waitForPrompt(job, data.prompt_id, 'audio', 300000);
  const audioFile = files[0];
  return { path: await downloadComfyFile(audioFile, `advert-${job.id}-music.wav`, input.musicPrompt || 'epic cinematic tech music'), ext: 'wav' };
}

async function runVoiceStage(job, input, script) {
  const provider = ttsProvider(input.ttsProvider);
  const ext = provider === 'fish' ? 'mp3' : 'wav';
  const voicePath = path.join(OUT_DIR, `advert-${job.id}-voice.${ext}`);
  await synthText(String(script).trim(), { provider, voice: provider === 'fish' ? '' : input.voice, outPath: voicePath });
  return { path: voicePath };
}

export async function runAdvertPipeline(job, input) {
  job.inputs = input;
  try {
    setStage(job, 'script', 'running');
    let script = input.script && input.script.trim() ? input.script.trim() : '';
    if (!script) {
      script = await generateScript(job, input.prompt || 'gaming PC sale');
    }
    job.script = script;
    if (job.cancelled) throw new Error('cancelled');
    setStage(job, 'script', 'done', { script });

    setStage(job, 'video', 'running');
    const video = await runVideoStage(job, input);
    if (job.cancelled) throw new Error('cancelled');
    setStage(job, 'video', 'done', { file: path.basename(video.path) });

    let music = null;
    if (input.music) {
      setStage(job, 'music', 'running');
      music = await runMusicStage(job, input);
      if (job.cancelled) throw new Error('cancelled');
      setStage(job, 'music', 'done', { file: path.basename(music.path) });
    } else {
      setStage(job, 'music', 'done', { skipped: true });
    }

    setStage(job, 'voice', 'running');
    const voice = await runVoiceStage(job, input, script);
    if (job.cancelled) throw new Error('cancelled');
    setStage(job, 'voice', 'done', { file: path.basename(voice.path) });

    setStage(job, 'mux', 'running');
    const muxed = await muxAdvert({
      video: video.path,
      narration: voice.path,
      music: music ? music.path : null,
      narrationVolume: input.narrationVolume ?? 1.0,
      musicVolume: input.musicVolume ?? 0.35,
    });
    if (job.cancelled) throw new Error('cancelled');
    setStage(job, 'mux', 'done', { file: path.basename(muxed.path) });
    setStage(job, 'done', 'done', { script });
    job.result = {
      url: muxed.url,
      path: muxed.path,
      duration: muxed.duration,
      frames: muxed.frames,
      script,
      video: path.basename(video.path),
      music: music ? path.basename(music.path) : null,
      voice: path.basename(voice.path),
    };
    recordHistory(job);
  } catch (err) {
    if (String(err.message).toLowerCase() === 'cancelled') {
      job.stageStatus = 'cancelled';
      job.error = '';
    } else {
      job.stageStatus = 'error';
      job.error = err.message;
    }
  }
  persistJobs();
}
