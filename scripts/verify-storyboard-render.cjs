/**
 * Verify a rendered storyboard reel.
 *
 * The thing that matters most is whether the i2v anchor ACTUALLY became the
 * first frame of the clip. The pipeline used to assume it did. We measure it:
 * frame 0 of each normalised scene clip against the anchor that was attached
 * to that scene, using two independent measures -
 *
 *   PSNR    - pixel fidelity. Measured reference on this GPU: 31.7 dB at 20
 *             steps (a real lock), 11.3 dB on the turbo LoRA at 8 steps (the
 *             lock had broken and the first frame was NOT the image).
 *   aHash   - 16x16 perceptual hash Hamming distance. Crop- and resize-
 *             insensitive, so it still answers "is this the same product?"
 *             even if the model re-framed the shot slightly.
 *
 * Plus the reel-level checks: exact duration, frame rate, resolution, an audio
 * stream, and evidence that the caption/footer burn actually changed pixels.
 *
 * Usage (inside the aigen container): node scripts/verify-storyboard-render.cjs <jobId>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const GENERATED = process.env.GENERATED_DIR || '/app/public/generated';
const ANCHORS = '/app/public/uploads/anchors';
const jobId = process.argv[2];
if (!jobId) {
  console.error('usage: node scripts/verify-storyboard-render.cjs <jobId>');
  process.exit(1);
}

let fail = 0;
const ok = (m) => console.log('  ok   ' + m);
const bad = (m) => { fail += 1; console.log('  FAIL ' + m); };

/**
 * ffmpeg writes its filter summaries to STDERR. execFileSync only hands back
 * stdout when the command SUCCEEDS, so a successful PSNR run looked like an
 * empty result. spawnSync gives us both streams either way.
 */
function ffRun(args) {
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}
function ffprobe(args) {
  const r = spawnSync('ffprobe', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('ffprobe failed: ' + (r.stderr || '').slice(0, 300));
  return JSON.parse(r.stdout);
}

/** 64-bit average hash from the FIRST frame, 16x16 greyscale. */
function ahash(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-'], {
    encoding: 'buffer', maxBuffer: 16 * 1024 * 1024,
  });
  const raw = r.stdout;
  if (!raw || raw.length < 256) throw new Error('ahash could not read a 16x16 frame from ' + file + ' (' + (raw ? raw.length : 0) + ' bytes)');
  const px = Array.from(raw.subarray(0, 256));
  const mean = px.reduce((a, b) => a + b, 0) / px.length;
  let bits = '';
  for (const p of px) bits += p > mean ? '1' : '0';
  return bits;
}
function hamming(a, b) {
  if (a.length !== b.length) throw new Error('hash length mismatch: ' + a.length + ' vs ' + b.length);
  let d = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) d += 1;
  return d;
}

/** PSNR between frame 0 of a clip and an anchor, both centre-cropped to the canvas. */
function keyframePsnr(clip, anchor) {
  const r = ffRun([
    '-v', 'info',
    '-i', clip,
    '-i', anchor,
    '-lavfi', `[1:v]scale=1344:768:force_original_aspect_ratio=increase,crop=1344:768[c];[0:v]trim=start_frame=0:end_frame=1,setpts=PTS-STARTPTS[a];[a][c]psnr`,
    '-f', 'null', '-',
  ]);
  const m = (r.stderr + r.stdout).match(/PSNR\s+y:([\d.]+).*?average:([\d.]+)/s);
  if (!m) return null;
  return { y: Number(m[1]), average: Number(m[2]) };
}

const workDir = path.join(GENERATED, `storyboard-${jobId}`);
console.log('=== verifying storyboard job ' + jobId + ' ===');
console.log('work dir: ' + workDir);
if (!fs.existsSync(workDir)) {
  bad('work dir does not exist - no scene was rendered');
  process.exit(1);
}

const sceneClips = fs.readdirSync(workDir).filter((f) => /^scene-\d+\.mp4$/.test(f)).sort();
console.log('scene clips: ' + sceneClips.length);
if (!sceneClips.length) { bad('no scene clips'); process.exit(1); }

// Which anchor belongs to which scene: the anchor file names are the same keys
// used in the fixture's sceneImages, so we check every anchor that was actually
// attached by asking the job record for its sceneImages.
const jobFile = '/app/public/adverts/jobs.json';
let sceneImages = [];
let jobResult = null;
try {
  const raw = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
  // The jobs file is keyed by job id, not an array and not { jobs: [...] }.
  const list = Array.isArray(raw) ? raw : (raw.jobs || Object.values(raw));
  const j = list.find((x) => x.id === jobId);
  if (j && j.inputs && Array.isArray(j.inputs.sceneImages)) sceneImages = j.inputs.sceneImages;
  if (j && j.result) jobResult = j.result;
} catch (e) {
  console.log('  note: could not read the job record (' + e.message + ')');
}
console.log('scene images on the job: ' + sceneImages.length);

const PASS_PSNR = 25;   // dB - far above the 11.3 dB broken-lock measurement
const PASS_HASH = 12;   // hamming distance on a 64-bit aHash

sceneClips.forEach((clipName, i) => {
  const clip = path.join(workDir, clipName);
  const sceneNo = i + 1;
  const entry = sceneImages.find((s) => Number(s.scene) === sceneNo);
  console.log('\n--- ' + clipName + ' ---');
  const probe = ffprobe(['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,nb_frames,r_frame_rate,duration', '-of', 'json', clip]);
  const v = probe.streams[0] || {};
  console.log('  video: ' + v.width + 'x' + v.height + ' fps=' + v.r_frame_rate + ' frames=' + v.nb_frames + ' dur=' + v.duration);
  if (Number(v.width) !== 1344 || Number(v.height) !== 768) bad('scene ' + sceneNo + ' is not 1344x768');
  else ok('scene ' + sceneNo + ' is 1344x768');

  if (!entry) {
    console.log('  note: no anchor was attached to scene ' + sceneNo + ' - nothing to compare');
    return;
  }
  const anchorName = path.basename(entry.url);
  const anchor = path.join(ANCHORS, anchorName);
  if (!fs.existsSync(anchor)) { bad('anchor missing: ' + anchor); return; }

  const psnr = keyframePsnr(clip, anchor);
  if (!psnr) {
    bad('scene ' + sceneNo + ': could not measure the keyframe PSNR');
  } else {
    console.log('  keyframe PSNR vs ' + anchorName + ': y=' + psnr.y.toFixed(2) + ' dB average=' + psnr.average.toFixed(2) + ' dB');
    if (psnr.average >= PASS_PSNR) ok('scene ' + sceneNo + ': the anchor IS the first frame (' + psnr.average.toFixed(1) + ' dB >= ' + PASS_PSNR + ')');
    else bad('scene ' + sceneNo + ': the first frame does NOT match the anchor (' + psnr.average.toFixed(1) + ' dB < ' + PASS_PSNR + ')');
  }

  const d = hamming(ahash(clip), ahash(anchor));
  console.log('  aHash distance vs ' + anchorName + ': ' + d + '/64');
  if (d <= PASS_HASH) ok('scene ' + sceneNo + ': perceptual match on the anchor (' + d + ' <= ' + PASS_HASH + ')');
  else bad('scene ' + sceneNo + ': perceptual mismatch against the anchor (' + d + ' > ' + PASS_HASH + ')');
});

// The finished reel. The captioned reel in the work dir is VIDEO ONLY by design
// (the captions are burned before the audio exists); the audio is added by the
// mux stage into the final deliverable, so that is the file to judge.
const captionedReel = path.join(workDir, 'reel-captions.mp4');
const reel = (jobResult && jobResult.path) || captionedReel;
if (!fs.existsSync(reel)) {
  bad('no final reel at ' + reel);
} else {
  console.log('\n--- final reel (' + reel + ') ---');
  const probe = ffprobe(['-v', 'error', '-show_entries', 'format=duration,size', '-show_entries', 'stream=index,codec_type,codec_name,width,height,r_frame_rate,duration,channels', '-of', 'json', reel]);
  console.log('  ' + JSON.stringify(probe));
  const v = (probe.streams || []).find((s) => s.codec_type === 'video');
  const a = (probe.streams || []).find((s) => s.codec_type === 'audio');
  const dur = Number(probe.format.duration);
  console.log('  duration: ' + dur.toFixed(3) + 's, size ' + (Number(probe.format.size) / 1048576).toFixed(2) + ' MB');
  if (v) ok('reel video: ' + v.codec_name + ' ' + v.width + 'x' + v.height + ' @ ' + v.r_frame_rate);
  else bad('reel has no video stream');
  if (a) ok('reel audio: ' + a.codec_name + ' ' + (a.channels || '?') + 'ch');
  else bad('reel has no audio stream');
  if (Math.abs(dur - 55) <= 0.5) ok('reel duration is 55s (+/-0.5)');
  else if (Math.abs(dur - 3) <= 0.5) ok('reel duration is 3s - the pre-flight clip');
  else bad('reel duration is ' + dur.toFixed(3) + 's, expected 55s');

  // The caption burn must have changed pixels. Compare the captioned reel's
  // frame 0 with the normalised scene 1 clip: identical pixels would mean no
  // overlay was drawn.
  const scene1 = path.join(workDir, 'scene-1.mp4');
  if (fs.existsSync(scene1) && fs.existsSync(captionedReel)) {
    const psnr = keyframePsnr(captionedReel, scene1);
    if (psnr && psnr.average < 60) ok('captions/footer were burned in (the captioned reel differs from the raw clip)');
    else if (psnr) bad('the captioned reel is pixel-identical to the raw clip - no overlay was burned');
  }
}

console.log(fail ? '\nVERIFY RESULT: ' + fail + ' FAILURE(S)' : '\nVERIFY RESULT: ALL CHECKS PASSED');
process.exit(fail ? 1 : 0);
