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

export async function muxAdvert({ video, narration = null, music = null, narrationVolume = 1.0, musicVolume = 0.35 }) {
  const info = await probeVideo(video);
  const duration = info.duration;
  if (!duration) throw new Error('Could not determine video duration for muxing.');

  const id = crypto.randomBytes(6).toString('hex');
  const outPath = path.join(OUT_DIR, `advert-${id}.mp4`);
  fs.mkdirSync(OUT_DIR, { recursive: true });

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

  const args = [
    ...inputs,
    ...(filter ? ['-filter_complex', filter] : []),
    ...map,
    '-t', String(duration.toFixed(3)),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
    ...(filter ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2'] : []),
    '-movflags', '+faststart',
    outPath,
  ];

  await execFileAsync(BIN, args, { timeout: 180000, windowsHide: true });
  return { path: outPath, url: `/generated/advert-${id}.mp4`, ...info };
}
