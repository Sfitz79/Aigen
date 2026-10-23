import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { getFfmpegPath, getFfprobePath } from './utils.js';

const execFileAsync = promisify(execFile);
const BIN = getFfmpegPath();
const PROBE = getFfprobePath();
const OUT_DIR = path.join(process.cwd(), 'public', 'generated');

function ffprobe(args) {
  return execFileAsync(PROBE, ['-v', 'error', ...args], { timeout: 30000, windowsHide: true }).then(
    (r) => r.stdout.trim()
  );
}

export async function probeVideo(videoPath) {
  const frames = Number(await ffprobe(['-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', videoPath]));
  const rateStr = await ffprobe(['-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', videoPath]);
  const [num, den] = rateStr.split('/').map(Number);
  const fps = den ? num / den : 16;
  const duration = frames && fps ? frames / fps : 0;
  return { frames, fps, duration };
}

export async function muxAdvert({ video, narration = null, music = null, narrationVolume = 1.0, musicVolume = 0.35, maxFileSizeMb = 0 }) {
  const info = await probeVideo(video);
  const duration = info.duration;
  if (!duration) throw new Error('Could not determine video duration for muxing.');

  const id = crypto.randomBytes(6).toString('hex');
  const outPath = path.join(OUT_DIR, `advert-${id}.mp4`);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // If a file-size target is set, compute a VBV bitrate cap so the
  // output lands under the limit. Audio is 192 kbps.
  let crf = '20';
  let maxrate = null;
  let videoBps = 0;
  if (maxFileSizeMb > 0 && duration > 0) {
    const totalBits = maxFileSizeMb * 1024 * 1024 * 8;
    const audioBits = 192000 * duration;
    videoBps = Math.floor(Math.max(totalBits - audioBits, 256000 * duration) / duration);
    maxrate = String(Math.floor(videoBps * 1.1));
    crf = '30';
  }

  const inputs = ['-y', '-i', video];
  const map = ['-map', '0:v'];
  let filter = null;

  if (narration && music) {
    inputs.push('-i', narration, '-i', music);
    filter =
      `[1:a]volume=${narrationVolume}[na];` +
      `[2:a]aloop=loop=-1:size=2147483647,volume=${musicVolume}[mu];` +
      `[na][mu]amix=inputs=2:duration=first:dropout_transition=0[mix]`;
    map.push('-map', '[mix]');
  } else if (narration) {
    inputs.push('-i', narration);
    filter = `[1:a]volume=${narrationVolume}[mix]`;
    map.push('-map', '[mix]');
  } else if (music) {
    inputs.push('-i', music);
    filter = `[1:a]aloop=loop=-1:size=2147483647,volume=${musicVolume}[mix]`;
    map.push('-map', '[mix]');
  }

  const rateArgs = maxrate
    ? ['-crf', crf, '-maxrate', maxrate, '-bufsize', String(videoBps || '')]
    : ['-crf', crf];

  const args = [
    ...inputs,
    ...(filter ? ['-filter_complex', filter] : []),
    ...map,
    '-t', String(duration.toFixed(3)),
    '-c:v', 'libx264', '-preset', 'medium', ...rateArgs,
    ...(filter ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2'] : []),
    '-movflags', '+faststart',
    outPath,
  ];

  await execFileAsync(BIN, args, { timeout: 180000, windowsHide: true });
  return { path: outPath, url: `/generated/advert-${id}.mp4`, ...info };
}
