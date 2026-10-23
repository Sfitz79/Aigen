/**
 * Measure the product's proportions in a rendered frame, against the source photo.
 *
 * This is the direct check for the defect that made the Boss reject the first
 * reel: H3 stretched the anchor to the canvas, so the RTX 5080 came out 1.400x
 * too wide (rendered aspect 3.232 vs source 2.308). Comparing the rendered
 * frame's product box to the ORIGINAL photo's product box answers the real
 * question - is the card the right shape on screen?
 *
 * Usage (in the aigen container): node scripts/check-anchor-frame.cjs <jobId> <scene> <anchorKey>
 *   e.g. node scripts/check-anchor-frame.cjs 2a7c204c80e4 1 gpu
 */
const fs = require('fs');
const { spawnSync } = require('child_process');

const jobId = process.argv[2];
const scene = Number(process.argv[3] || 1);
const key = process.argv[4] || 'gpu';
const WHITE = 238;

function dims(f) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f], { encoding: 'utf8' });
  const [w, h] = r.stdout.trim().split(',').map(Number);
  return { w, h };
}
function rawRgb(f, w, h) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 });
  if (!r.stdout || r.stdout.length < w * h * 3) throw new Error('no raw pixels from ' + f);
  return r.stdout;
}
function productBox(buf, w, h) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 3;
      if (buf[i] < WHITE || buf[i + 1] < WHITE || buf[i + 2] < WHITE) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const frame = `/tmp/frame-${jobId}-${scene}.png`;
const clip = `/app/public/generated/storyboard-${jobId}/scene-${scene}.mp4`;
if (!fs.existsSync(clip)) { console.log('FAIL: no clip at ' + clip); process.exit(1); }
spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', clip, '-frames:v', '1', frame]);
const fd = dims(frame);
const fbox = productBox(rawRgb(frame, fd.w, fd.h), fd.w, fd.h);

const src = `/app/public/uploads/anchors/originals/${key}.jpg`;
const sd = dims(src);
const sbox = productBox(rawRgb(src, sd.w, sd.h), sd.w, sd.h);

console.log('source  ' + key + '.jpg ' + sd.w + 'x' + sd.h + '  product ' + sbox.w + 'x' + sbox.h +
  '  aspect ' + (sbox.w / sbox.h).toFixed(3));
console.log('render  scene-' + scene + '  ' + fd.w + 'x' + fd.h + '  product ' + fbox.w + 'x' + fbox.h +
  '  aspect ' + (fbox.w / fbox.h).toFixed(3));
const drift = Math.abs((fbox.w / fbox.h) - (sbox.w / sbox.h)) / (sbox.w / sbox.h);
console.log('\nproportion drift: ' + (drift * 100).toFixed(2) + '%  (the rejected reel measured 40.0%)');
console.log(drift < 0.05 ? 'PASS - the product is the right shape on screen' : 'FAIL - still distorted');
process.exit(drift < 0.05 ? 0 : 1);
