import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { textToSrt, writeSrtFile } from './subtitles.js';
import { getFfmpegPath } from './utils.js';
import { writePath } from './runtimeStore.js';

// On Vercel process.cwd() is /var/task, which is READ-ONLY, so mkdir here threw
// `ENOENT ... mkdir '/var/task/public/generated/videos'` and took down
// /api/video/status and /api/video/compose with a 500. Locally this still
// resolves to the original public/generated/videos path, unchanged.
const OUTPUT_DIR = writePath('public', 'generated', 'videos');
const TEMP_DIR = path.join(os.tmpdir(), 'aigen-video');

function ensureDirs() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

function randomId() {
  return crypto.randomBytes(6).toString('hex');
}

function ffmpeg() {
  return getFfmpegPath();
}

function runFFmpeg(args, timeoutMs = 300000) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg(), args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => { child.kill(); reject(new Error('FFmpeg timed out')); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited ${code}: ${stderr.slice(-500)}`));
    });
  });
}

export async function getMediaDuration(filePath) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg(), [
      '-i', filePath,
      '-f', 'null', '-'
    ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', () => {
      const match = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2})\.(\d{2})/);
      if (match) {
        const secs = parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseInt(match[3]) + parseInt(match[4]) / 100;
        resolve(secs);
      } else {
        reject(new Error('Cannot determine media duration'));
      }
    });
  });
}

export async function concatClips(clipPaths, outPath) {
  const listFile = path.join(TEMP_DIR, `concat-${randomId()}.txt`);
  fs.mkdirSync(path.dirname(listFile), { recursive: true });
  const content = clipPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
  fs.writeFileSync(listFile, content, 'utf8');

  try {
    await runFFmpeg([
      '-f', 'concat', '-safe', '0', '-i', listFile,
      '-c', 'copy', '-y', outPath,
    ]);
  } finally {
    try { fs.unlinkSync(listFile); } catch {}
  }
  return outPath;
}

/**
 * Normalise one generated scene clip to the reel's exact canvas, frame rate and
 * duration, with no audio. H3 snaps its frame count UP to the 17k+5 grid, so the
 * raw clip can be up to ~0.7s longer than requested - `-t` trims it; `tpad`
 * clones the final frame if it is ever short. All scenes are encoded with the
 * same parameters so the concat demuxer can stream-copy them.
 */
export async function normalizeSceneClip(inputPath, outPath, { width, height, fps = 24, seconds }) {
  const target = Number(seconds);
  if (!Number.isFinite(target) || target <= 0) throw new Error('normalizeSceneClip needs a positive duration in seconds.');
  const filter = [
    `fps=${fps}`,
    `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,
    'setsar=1',
    'tpad=stop_mode=clone:stop_duration=2',
  ].join(',');
  await runFFmpeg([
    '-i', inputPath,
    '-vf', filter,
    '-t', target.toFixed(3),
    '-an',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-y', outPath,
  ], 300000);
  return outPath;
}

function escapeFilterPath(p) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

/** Wrap caption text for drawtext at a word boundary (drawtext does not wrap). */
function wrapCaption(text, perLine = 38) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && (line.length + 1 + word.length) > perLine) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3).join('\n');
}

/**
 * Burn per-scene captions (plus an optional persistent footer) into a finished
 * reel. Text is passed through files, not the filter string, so apostrophes,
 * colons and percent signs in real marketing copy cannot break the graph.
 * Requires an ffmpeg build with libfreetype (the Dockerfile installs one) and
 * a real font file - there is no silent fallback if the font is missing.
 */
export async function burnTextOverlays(videoPath, overlays, outPath, opts = {}) {
  const { width = 1344, height = 768, fontPath, footer = '' } = opts;
  if (!fontPath || !fs.existsSync(fontPath)) {
    throw new Error(`Caption font not found at ${fontPath}. Captions were not rendered.`);
  }
  const items = (overlays || []).filter((o) => o && o.text);
  if (!items.length && !footer) {
    fs.copyFileSync(videoPath, outPath);
    return outPath;
  }
  fs.mkdirSync(TEMP_DIR, { recursive: true });
  const id = randomId();
  const font = escapeFilterPath(fontPath);
  const fontSize = Math.max(20, Math.round(height / 16));
  const filters = [];

  items.forEach((item, index) => {
    const textFile = path.join(TEMP_DIR, `caption-${id}-${index}.txt`);
    fs.writeFileSync(textFile, wrapCaption(item.text), 'utf8');
    const start = Number(item.start) || 0;
    const end = Number(item.end) || start + 1;
    filters.push(
      `drawtext=fontfile=${font}:textfile=${escapeFilterPath(textFile)}:fontsize=${fontSize}` +
      `:fontcolor=white:borderw=${Math.max(2, Math.round(fontSize / 16))}:bordercolor=black@0.9` +
      `:line_spacing=${Math.round(fontSize / 5)}` +
      `:x=(w-text_w)/2:y=h*0.80:enable='between(t,${start.toFixed(2)},${end.toFixed(2)})'`
    );
  });

  if (footer) {
    const textFile = path.join(TEMP_DIR, `footer-${id}.txt`);
    fs.writeFileSync(textFile, footer, 'utf8');
    filters.push(
      `drawtext=fontfile=${font}:textfile=${escapeFilterPath(textFile)}:fontsize=${Math.max(14, Math.round(height / 30))}` +
      `:fontcolor=white@0.85:borderw=2:bordercolor=black@0.8:x=(w-text_w)/2:y=h*0.94`
    );
  }

  try {
    await runFFmpeg([
      '-i', videoPath,
      '-vf', filters.join(','),
      '-an',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-y', outPath,
    ], 600000);
  } finally {
    for (const f of fs.readdirSync(TEMP_DIR).filter((x) => x.startsWith(`caption-${id}`) || x.startsWith(`footer-${id}`))) {
      try { fs.unlinkSync(path.join(TEMP_DIR, f)); } catch {}
    }
  }
  return outPath;
}

export async function addSubtitles(videoPath, srtPath, outPath, opts = {}) {
  const {
    fontSize = 22,
    fontColor = 'white',
    outlineColor = 'black',
    outlineWidth = 2,
    position = 'bottom',
    marginV = 30,
  } = opts;

  const posMap = { top: 'y=h*0.05', center: 'y=(h-th)/2', bottom: `y=h-th-${marginV}` };
  const yPos = posMap[position] || posMap.bottom;

  const filter = `subtitles='${srtPath.replace(/\\/g, '/').replace(/:/g, '\\:')}'` +
    `:force_style='FontSize=${fontSize},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=${outlineWidth},Shadow=0,MarginV=${marginV}'`;

  await runFFmpeg([
    '-i', videoPath,
    '-vf', filter,
    '-c:a', 'copy',
    '-y', outPath,
  ]);
  return outPath;
}

export async function mixBackgroundMusic(videoPath, musicPath, outPath, opts = {}) {
  const {
    musicVolume = 0.15,
    fadeOutDuration = 3,
  } = opts;

  let videoDuration;
  try {
    videoDuration = await getMediaDuration(videoPath);
  } catch {
    videoDuration = 30;
  }

  const fadeOut = Math.min(fadeOutDuration, videoDuration * 0.2);
  const audioFilter = [
    `[1:a]aloop=loop=-1:size=2e+09,atrim=0:${videoDuration},volume=${musicVolume},afade=t=out:st=${videoDuration - fadeOut}:d=${fadeOut}[bgm]`,
    `[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=2[out]`,
  ].join(';');

  await runFFmpeg([
    '-i', videoPath,
    '-i', musicPath,
    '-filter_complex', audioFilter,
    '-map', '0:v',
    '-map', '[out]',
    '-c:v', 'copy',
    '-y', outPath,
  ]);
  return outPath;
}

export async function resizeVideo(videoPath, outPath, targetWidth, targetHeight) {
  const scaleFilter = `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:color=black`;

  await runFFmpeg([
    '-i', videoPath,
    '-vf', scaleFilter,
    '-c:a', 'copy',
    '-y', outPath,
  ]);
  return outPath;
}

export async function generateSilentAudio(durationSeconds, outPath) {
  await runFFmpeg([
    '-f', 'lavfi', '-i', `anullsrc=r=44100:cl=mono`,
    '-t', String(durationSeconds),
    '-codec:a', 'libmp3lame',
    '-y', outPath,
  ]);
  return outPath;
}

export async function composeVideo({
  clips = [],
  narrationPath,
  subtitleText,
  bgmPath,
  bgmVolume = 0.15,
  outputWidth = 1920,
  outputHeight = 1080,
  subtitleOptions = {},
}) {
  ensureDirs();
  const id = randomId();
  const workDir = path.join(TEMP_DIR, `pipeline-${id}`);
  fs.mkdirSync(workDir, { recursive: true });

  try {
    let narrationDuration = 30;
    if (narrationPath) {
      try {
        narrationDuration = await getMediaDuration(narrationPath);
      } catch { /* use default */ }
    }

    const processedClips = [];
    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i];
      const resizedPath = path.join(workDir, `clip-${i}.mp4`);
      try {
        await resizeVideo(clip.localPath || clip.path, resizedPath, outputWidth, outputHeight);
        processedClips.push(resizedPath);
      } catch (err) {
        console.warn(`Failed to process clip ${i}:`, err.message);
      }
    }

    if (processedClips.length === 0) {
      throw new Error('No valid video clips to compose. Add stock footage or generate clips first.');
    }

    const concatPath = path.join(workDir, 'concat.mp4');
    if (processedClips.length === 1) {
      fs.copyFileSync(processedClips[0], concatPath);
    } else {
      await concatClips(processedClips, concatPath);
    }

    let videoWithSubs = concatPath;
    if (subtitleText) {
      const srtPath = path.join(workDir, 'subtitles.srt');
      const srtContent = textToSrt(subtitleText, { duration: narrationDuration });
      writeSrtFile(srtContent, srtPath);
      const subsPath = path.join(workDir, 'with-subs.mp4');
      await addSubtitles(concatPath, srtPath, subsPath, subtitleOptions);
      videoWithSubs = subsPath;
    }

    let finalVideo = videoWithSubs;
    if (narrationPath) {
      const withAudioPath = path.join(workDir, 'with-audio.mp4');
      await runFFmpeg([
        '-i', videoWithSubs,
        '-i', narrationPath,
        '-map', '0:v',
        '-map', '1:a',
        '-c:v', 'copy',
        '-shortest',
        '-y', withAudioPath,
      ]);
      finalVideo = withAudioPath;
    }

    if (bgmPath) {
      const withBgmPath = path.join(workDir, 'with-bgm.mp4');
      await mixBackgroundMusic(finalVideo, bgmPath, withBgmPath, { musicVolume: bgmVolume });
      finalVideo = withBgmPath;
    }

    const outputPath = path.join(OUTPUT_DIR, `video-${id}.mp4`);
    fs.copyFileSync(finalVideo, outputPath);

    return {
      path: outputPath,
      url: `/generated/videos/video-${id}.mp4`,
      duration: narrationDuration,
      width: outputWidth,
      height: outputHeight,
    };
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch {}
  }
}

export async function generateAdvertVideo({
  script,
  subject,
  clips = [],
  narrationPath,
  bgmPath,
  bgmVolume = 0.15,
  outputWidth = 1080,
  outputHeight = 1920,
  subtitleOptions = {},
}) {
  return composeVideo({
    clips,
    narrationPath,
    subtitleText: script,
    bgmPath,
    bgmVolume,
    outputWidth,
    outputHeight,
    subtitleOptions,
  });
}

export function listGeneratedVideos() {
  ensureDirs();
  try {
    return fs.readdirSync(OUTPUT_DIR)
      .filter((f) => f.endsWith('.mp4'))
      .map((f) => ({
        filename: f,
        url: `/generated/videos/${f}`,
        created: fs.statSync(path.join(OUTPUT_DIR, f)).birthtime.toISOString(),
      }))
      .sort((a, b) => b.created.localeCompare(a.created));
  } catch {
    return [];
  }
}

export function getVideoSettings() {
  return {
    ffmpegPath: ffmpeg(),
    outputDir: OUTPUT_DIR,
  };
}
