import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, generatedDir, ensureDir } from './config.js';
import { loadWorkflow, injectWorkflow, queueWorkflow, getHistory, extractFiles, uploadImageToComfy } from './comfy.js';
import { muxAdvert } from './mux.js';
import { synthText, ttsProvider } from './tts.js';
import { generateText } from './llm.js';
import { brandProofContext } from './brandProof.js';
import { composePcAdvertVisual } from './advertVisual.js';
import { normalizeSceneClip, burnTextOverlays, concatClips, getMediaDuration } from './videoPipeline.js';
import { parseStoryboard, h3FrameCount, h3Canvas, H3 } from './storyboard.js';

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

const PIPELINE_STAGES = ['storyboard', 'script', 'video', 'music', 'voice', 'mux', 'done'];

function makeJob() {
  return {
    id: crypto.randomBytes(6).toString('hex'),
    stage: 'storyboard',
    stageStatus: 'pending',
    stages: {
      storyboard: { status: 'pending', label: 'Storyboard' },
      script: { status: 'pending', label: 'Script' },
      video: { status: 'pending', label: 'Video' },
      music: { status: 'pending', label: 'Music' },
      voice: { status: 'pending', label: 'Voice' },
      mux: { status: 'pending', label: 'Render MP4' },
    },
    progress: 0,
    error: '',
    warnings: [],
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
  const visual = composePcAdvertVisual({
    type: 'video',
    customPrompt: input.videoPrompt || input.prompt,
    caseName: input.caseName || '',
    gpu: input.gpu || '',
    scene: input.scene || '',
  });
  const prompt = `${visual.prompt}${referenceNote}`;
  const frames = Number(input.length) || 33;
  injectWorkflow(wf, {
    prompt,
    negative: visual.negative || '',
    seed: Math.floor(Math.random() * 2 ** 31),
    ckpt: input.videoModel || input.videoCkpt || CONFIG.videoCkpt,
    vae: CONFIG.videoVae,
    steps: Number(input.steps) || 25,
    length: frames,
    width: w,
    height: h,
    cfg: 5.0,
  });
  const data = await queueWorkflow(wf, 'aigen-advert-' + job.id);
  if (data.error) throw new Error('Video workflow rejected: ' + JSON.stringify(data.error).slice(0, 300));
  const files = await waitForPrompt(job, data.prompt_id, 'video', 900000);
  const videoFile = files[0];
  return { path: await downloadComfyFile(videoFile, `advert-${job.id}-video.webm`, prompt), ext: 'webm', frames };
}

async function runMusicStage(job, input) {
  const wf = loadWorkflow('audio', null);
  const requested = Number(input.musicDuration);
  const durationSec = Math.max(5, Math.ceil(
    Number.isFinite(requested) && requested > 0
      ? requested
      : (Number(input.length) || 33) / (Number(input.fps) || 24)
  ));
  injectWorkflow(wf, {
    prompt: input.musicPrompt || 'epic cinematic tech music, futuristic synths, driving drums, professional production',
    lyrics: '',
    seed: Math.floor(Math.random() * 2 ** 31),
    ckpt: input.musicModel && input.musicModel !== 'minimax-music-3' && input.musicModel !== 'yue-2' && input.musicModel !== 'sonilo'
      ? input.musicModel
      : input.audioCkpt || CONFIG.audioCkpt,
    duration: durationSec,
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

// MiniMax H3 is the only installed model that can do image-to-video, and its
// graph uses dedicated VAEs, so it ignores the quick-mode Wan checkpoint by design.
const H3_MODEL = 'minimax_h3_fl2va_pruned_int8_convrot.safetensors';
const H3_VIDEO_VAE = 'minimax_h3_video_vae_fp16.safetensors';
const H3_SCENE_STYLE = 'Photorealistic cinematic product advert, consistent brand look, clean lighting, shallow depth of field, no on-screen text, no watermarks.';

function captionFontPath() {
  if (process.env.CAPTION_FONT_PATH) return process.env.CAPTION_FONT_PATH;
  const candidates = process.platform === 'win32'
    ? ['C:\\Windows\\Fonts\\arialbd.ttf', 'C:\\Windows\\Fonts\\segoeuib.ttf']
    : ['/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}

/** Resolve a studio-provided image URL to a real file inside public/, refusing traversal. */
function resolvePublicImage(url) {
  const clean = String(url || '').split('?')[0];
  if (!/^\/(?:uploads|generated)\//.test(clean)) return null;
  const root = path.join(process.cwd(), 'public');
  const abs = path.join(root, clean.replace(/^\//, ''));
  if (!abs.startsWith(root + path.sep)) return null;
  return fs.existsSync(abs) ? abs : null;
}

async function generateStoryboardScript(prompt, storyboard) {
  const words = Math.max(20, Math.round(storyboard.totalSeconds * 2.3));
  const brandRef = brandProofContext();
  const text = await generateText({
    system: `You are a senior marketing manager for pctechguyonline.com, a UK custom gaming PC builder. Write the spoken voiceover for an advert of exactly ${storyboard.totalSeconds} seconds (about ${words} words). UK English, natural enthusiast voice, no corporate jargon. ${brandRef}`,
    prompt: `Write the voiceover for this storyboard:\n${storyboard.scenes.map((s) => `Scene ${s.n} (${s.start}-${s.end}s): ${s.shot}`).join('\n')}\n\nBrief: ${prompt || 'PCTechGuyOnline custom PC advert'}`,
    temperature: 0.8,
    maxTokens: 500,
  });
  return (text || '').trim();
}

/**
 * Per-scene ComfyUI budget, DERIVED from the measurement instead of being a magic
 * number.
 *
 * MEASURED 2026-10-21 on the RTX 5060 Ti, job 2ba2dc42ac11 (11 scenes x 5 s = 124
 * frames each, 20 steps). 8 of 11 scenes rendered before scene 9 crossed the old
 * hard-coded 45 min ceiling and the job died. Per-scene wall clock, reconstructed
 * from the raw clip timestamps and the stage log:
 *
 *   scene 1  42 min    scene 5  28 min
 *   scene 2  34 min    scene 6  30 min
 *   scene 3  32 min    scene 7  31 min
 *   scene 4  28 min    scene 8  32 min
 *   scene 9  > 45 min  (crossed the ceiling - the job died there)
 *
 * So the worst case is 42 min (scene 1), the steady state is 28-34 min, and 103 s/it
 * x 20 steps = 34.3 min for a 124-frame scene. The old ceiling was only 1.32x the
 * steady state and it was still crossed.
 *
 * H3 diffusion cost is linear in the frame count, so the budget scales with both the
 * step count and the frame count. 20 steps at 124 frames => 34.3 min x 2.6 = 89 min.
 */
const H3_MEASURED_MS_PER_STEP_AT_124_FRAMES = 103000;
const H3_BUDGET_HEADROOM = 2.6;
const H3_MIN_SCENE_BUDGET_MS = 30 * 60000;

function sceneBudgetMs(steps, frames) {
  const measured = H3_MEASURED_MS_PER_STEP_AT_124_FRAMES * steps * (frames / 124);
  return Math.max(H3_MIN_SCENE_BUDGET_MS, Math.ceil(measured * H3_BUDGET_HEADROOM));
}

/**
 * Render every storyboard scene as its own H3 job, then normalise and stitch.
 * Per-scene queueing gives real progress (scene 3 of 11) and means a failure
 * only costs one scene, not the whole reel.
 */
async function runStoryboardVideoStage(job, input, storyboard) {
  const [reqW, reqH] = String(input.size || '1344x768').split('x').map(Number);
  const [width, height] = h3Canvas(reqW || 1344, reqH || 768);
  const steps = Math.max(4, Number(input.steps) || 20);
  // MEASURED 2026-10-19 on the RTX 5060 Ti, 1344x768 / 73 frames:
  //   20 steps, no LoRA  -> keyframe PSNR 31.7 dB (image IS the first frame), ~19.4 min
  //   turbo LoRA @16     -> keyframe PSNR 31.5 dB, ~19.7 min (no speed gain)
  //   turbo LoRA @8      -> keyframe PSNR 11.3 dB (first frame is NOT locked), ~12.4 min
  // So the turbo LoRA only buys speed at the steps where it stops binding the
  // image. When a scene has an attached image, dropping below 20 risks the exact
  // replica the storyboard mode exists for - it is allowed, but flagged loudly.
  const turbo = steps < 20;
  const requestedByImage = [];
  const workDir = path.join(OUT_DIR, `storyboard-${job.id}`);
  fs.mkdirSync(workDir, { recursive: true });
  const clips = [];

  for (let index = 0; index < storyboard.scenes.length; index += 1) {
    if (job.cancelled) throw new Error('cancelled');
    const scene = storyboard.scenes[index];
    setStage(job, 'video', 'running', {
      detail: `Scene ${index + 1} of ${storyboard.scenes.length} generating`,
      scene: index + 1,
      scenes: storyboard.scenes.length,
    });

    const imageEntry = (input.sceneImages || []).find((x) => Number(x?.scene) === scene.n);
    const frames = h3FrameCount(scene.seconds);
    const budgetMs = sceneBudgetMs(steps, frames);
    let comfyImage = '';
    let imageNote = '';
    if (imageEntry?.url) {
      const local = resolvePublicImage(imageEntry.url);
      if (!local) throw new Error(`Scene ${scene.n}: the attached image could not be found on disk. Re-attach it and retry.`);
      const ext = path.extname(local) || '.png';
      comfyImage = await uploadImageToComfy(local, `story-${job.id}-scene-${scene.n}${ext}`);
      imageNote = ' Use the supplied image as the exact first frame: match its product, materials, colours, branding and lighting.';
      if (turbo) requestedByImage.push(scene.n);
    }

    const wf = loadWorkflow(`h3-${comfyImage ? 'i2v' : 't2v'}${turbo ? '-turbo' : ''}`, null);
    const prompt = `${scene.shot}. ${H3_SCENE_STYLE}${imageNote}`;
    injectWorkflow(wf, {
      prompt,
      refImage: comfyImage || undefined,
      seed: Math.floor(Math.random() * 2 ** 31),
      ckpt: H3_MODEL,
      vae: H3_VIDEO_VAE,
      steps,
      length: frames,
      width,
      height,
      prefix: `aigen/story-${job.id}-${index + 1}`,
    });
    const data = await queueWorkflow(wf, `aigen-story-${job.id}-${index + 1}`);
    if (data.error) throw new Error(`Scene ${scene.n} rejected by ComfyUI: ${JSON.stringify(data.error).slice(0, 300)}`);
    const sceneStarted = Date.now();
    const files = await waitForPrompt(job, data.prompt_id, 'video', budgetMs);
    const sceneMinutes = Math.round((Date.now() - sceneStarted) / 60000);
    const raw = await downloadComfyFile(files[0], `storyboard-${job.id}-raw-${index + 1}.mp4`, prompt);
    const clip = path.join(workDir, `scene-${index + 1}.mp4`);
    await normalizeSceneClip(raw, clip, { width, height, fps: H3.fps, seconds: scene.seconds });
    clips.push(clip);
    setStage(job, 'video', 'running', {
      detail: `Scene ${index + 1} of ${storyboard.scenes.length} generating (last scene took ${sceneMinutes} min of a ${Math.round(budgetMs / 60000)} min budget)`,
      scene: index + 1,
      scenes: storyboard.scenes.length,
      lastSceneMinutes: sceneMinutes,
      sceneBudgetMinutes: Math.round(budgetMs / 60000),
    });
  }

  if (!clips.length) throw new Error('No scene clips were produced.');
  if (requestedByImage.length) {
    job.warnings.push(`Scenes ${requestedByImage.join(', ')} used the turbo LoRA at ${steps} steps, which is fast but does NOT lock the first frame to the attached image. Use 20 steps for accurate replicas.`);
  }
  const concatenated = path.join(OUT_DIR, `advert-${job.id}-video.mp4`);
  await concatClips(clips, concatenated);
  const captioned = path.join(workDir, 'reel-captions.mp4');
  await burnTextOverlays(
    concatenated,
    storyboard.scenes.map((s) => ({ text: s.overlay, start: s.start, end: s.end })),
    captioned,
    { width, height, fontPath: captionFontPath(), footer: storyboard.brandLine }
  );
  return { path: captioned, ext: 'mp4', frames: Math.round(storyboard.totalSeconds * H3.fps), width, height };
}

export async function runAdvertPipeline(job, input) {
  job.inputs = input;
  try {
    let script;
    let storyboard = null;
    let video;
    let music = null;

    if (input.mode === 'storyboard') {
      setStage(job, 'storyboard', 'running');
      storyboard = await parseStoryboard(input.storyboard);
      job.storyboard = storyboard;
      setStage(job, 'storyboard', 'done', {
        scenes: storyboard.scenes.length,
        seconds: storyboard.totalSeconds,
        source: storyboard.source,
      });
      if (job.cancelled) throw new Error('cancelled');

      setStage(job, 'script', 'running');
      script = storyboard.voiceover || (input.script && input.script.trim()) || '';
      const autoScript = !script;
      if (!script) script = await generateStoryboardScript(input.prompt || 'PCTechGuyOnline advert', storyboard);
      if (!script) throw new Error('The storyboard has no voiceover and none could be written. Add a "Voiceover Script:" section.');
      storyboard.voiceover = script;
      job.script = script;
      if (job.cancelled) throw new Error('cancelled');
      setStage(job, 'script', 'done', { script, auto: autoScript });

      setStage(job, 'video', 'running');
      video = await runStoryboardVideoStage(job, input, storyboard);
      if (job.cancelled) throw new Error('cancelled');
      setStage(job, 'video', 'done', { file: path.basename(video.path) });

      if (input.music) {
        setStage(job, 'music', 'running');
        music = await runMusicStage(job, {
          ...input,
          musicDuration: storyboard.totalSeconds,
          musicPrompt: input.musicPrompt || storyboard.musicBrief || undefined,
        });
        if (job.cancelled) throw new Error('cancelled');
        setStage(job, 'music', 'done', { file: path.basename(music.path) });
      } else {
        setStage(job, 'music', 'done', { skipped: true });
      }
    } else {
      setStage(job, 'storyboard', 'done', { skipped: true });

      setStage(job, 'script', 'running');
      script = input.script && input.script.trim() ? input.script.trim() : '';
      if (!script) {
        script = await generateScript(job, input.prompt || 'gaming PC sale');
      }
      job.script = script;
      if (job.cancelled) throw new Error('cancelled');
      setStage(job, 'script', 'done', { script });

      setStage(job, 'video', 'running');
      video = await runVideoStage(job, input);
      if (job.cancelled) throw new Error('cancelled');
      setStage(job, 'video', 'done', { file: path.basename(video.path) });

      if (input.music) {
        setStage(job, 'music', 'running');
        music = await runMusicStage(job, input);
        if (job.cancelled) throw new Error('cancelled');
        setStage(job, 'music', 'done', { file: path.basename(music.path) });
      } else {
        setStage(job, 'music', 'done', { skipped: true });
      }
    }

    setStage(job, 'voice', 'running');
    const voice = await runVoiceStage(job, input, script);
    if (job.cancelled) throw new Error('cancelled');
    if (storyboard) {
      const voiceSeconds = await getMediaDuration(voice.path).catch(() => 0);
      if (voiceSeconds > storyboard.totalSeconds + 0.5) {
        job.warnings.push(`Voiceover is ${voiceSeconds.toFixed(1)}s but the video is ${storyboard.totalSeconds}s. The narration will be cut off — shorten the script or extend the last scene.`);
      }
    }
    setStage(job, 'voice', 'done', { file: path.basename(voice.path) });

    setStage(job, 'mux', 'running');
    const muxed = await muxAdvert({
      video: video.path,
      narration: voice.path,
      music: music ? music.path : null,
      narrationVolume: input.narrationVolume ?? 1.0,
      musicVolume: input.musicVolume ?? 0.35,
      maxFileSizeMb: Number(input.maxFileSizeMb) || 0,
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
      mode: input.mode === 'storyboard' ? 'storyboard' : 'quick',
      storyboard: storyboard
        ? { scenes: storyboard.scenes.length, totalSeconds: storyboard.totalSeconds, source: storyboard.source }
        : null,
      warnings: job.warnings.slice(),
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
