/**
 * Prepare the storyboard anchors for the H3 canvas.
 *
 * WHY THIS EXISTS - measured, not guessed:
 *   MiniMaxH3ImageToVideo runs `comfy.utils.common_upscale(img, width, height,
 *   "lanczos", crop="disabled")` (comfy_extras/nodes_minimax_h3.py). With crop
 *   "disabled" that is a PLAIN STRETCH - no aspect preservation, no crop.
 *
 *   Our anchors are square-ish (1200x1200, 800x792, 640x480, 1024x819) and the
 *   canvas is 1344x768 (aspect 1.75). So H3 stretched every reference
 *   horizontally, and the rendered RTX 5080 came out at aspect 3.23 against the
 *   source photo's 2.31 - the card was visibly 1.40x too wide. That is a
 *   customer-visible defect in an advert.
 *
 *   Proof that the lock itself was fine: frame 0 of the pre-flight clip scored
 *   36.1 dB PSNR against the STRETCHED anchor (12.4 dB against a centre crop),
 *   i.e. the image WAS the first frame - just distorted.
 *
 * THE FIX: hand H3 an anchor that is already exactly 1344x768 with the product
 * at its true proportions, so the node's stretch becomes an identity operation.
 *
 *   1. find the product's bounding box (anything darker than white),
 *   2. crop to it with a margin,
 *   3. scale to FIT the canvas without distortion,
 *   4. fill the remainder by SMEARING the edge pixels outwards.
 *
 * Step 4 matters: a flat white pad would put a hard white edge against the
 * PSU photo, whose background is a white-to-grey gradient. Smearing carries
 * the gradient with it, so there is no seam on any anchor.
 *
 * The padding is built in Node rather than ffmpeg because ffmpeg's fillborders
 * refuses to expand a still image in this build (measured: it returned the
 * unscaled 712x768).
 *
 * Usage: node scripts/prepare-storyboard-anchors.cjs <sourceDir> <targetDir>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SRC = process.argv[2] || '/app/public/uploads/anchors/originals';
const DST = process.argv[3] || '/app/public/uploads/anchors';
const CANVAS_W = 1344;
const CANVAS_H = 768;
const WHITE = 238;        // anything darker than this counts as product
const MARGIN = 0.08;      // keep 8% breathing room around the product

let fail = 0;
const bad = (m) => { fail += 1; console.log('  FAIL ' + m); };

function dims(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const [w, h] = r.stdout.trim().split(',').map(Number);
  return { w, h };
}

function rawRgb(file, w, h) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], {
    encoding: 'buffer', maxBuffer: 512 * 1024 * 1024,
  }).stdout;
  if (!r || r.length < w * h * 3) throw new Error('could not read raw pixels from ' + file);
  return r;
}

/** Bounding box of the non-white product in the image. */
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

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + (r.stderr || '').slice(0, 400));
}

/**
 * Bounding box of the actual PRODUCT, by structure rather than by "not white".
 *
 * The PSU photo has a white-to-grey vertical gradient, so every pixel counts as
 * "not white" and the colour test measures the backdrop instead of the unit.
 * A row or column that CONTAINS the product has real contrast across it; a
 * pure gradient row is almost uniform. That is what this detects.
 */
function structureBox(buf, w, h) {
  const grey = (x, y) => {
    const i = (y * w + x) * 3;
    return 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
  };
  const rowRange = new Array(h).fill(0);
  for (let y = 0; y < h; y += 1) {
    let lo = 255, hi = 0;
    for (let x = 0; x < w; x += 1) {
      const g = grey(x, y);
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
    rowRange[y] = hi - lo;
  }
  let y0 = -1, y1 = -1;
  for (let y = 0; y < h; y += 1) {
    if (rowRange[y] > 14) { if (y0 < 0) y0 = y; y1 = y; }
  }
  if (y0 < 0) return null;
  // Column band inside the detected rows.
  const colRange = new Array(w).fill(0);
  for (let x = 0; x < w; x += 1) {
    let lo = 255, hi = 0;
    for (let y = y0; y <= y1; y += 1) {
      const g = grey(x, y);
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
    colRange[x] = hi - lo;
  }
  let x0 = -1, x1 = -1;
  for (let x = 0; x < w; x += 1) {
    if (colRange[x] > 14) { if (x0 < 0) x0 = x; x1 = x; }
  }
  if (x0 < 0) { x0 = 0; x1 = w - 1; }
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Build a WxH canvas by smearing the edges of a w x h RGB buffer outwards. */
function smearToCanvas(buf, w, h, W, H) {
  const out = Buffer.alloc(W * H * 3);
  const bl = Math.floor((W - w) / 2);
  const bt = Math.floor((H - h) / 2);
  for (let y = 0; y < H; y += 1) {
    // Which source row does this output row come from?
    let sy;
    if (y < bt) sy = 0;
    else if (y >= bt + h) sy = h - 1;
    else sy = y - bt;
    for (let x = 0; x < W; x += 1) {
      let sx;
      if (x < bl) sx = 0;
      else if (x >= bl + w) sx = w - 1;
      else sx = x - bl;
      const si = (sy * w + sx) * 3;
      const di = (y * W + x) * 3;
      out[di] = buf[si];
      out[di + 1] = buf[si + 1];
      out[di + 2] = buf[si + 2];
    }
  }
  return out;
}

fs.mkdirSync(DST, { recursive: true });
const files = fs.readdirSync(SRC).filter((f) => /\.(jpg|jpeg|png)$/i.test(f)).sort();
const manifest = {};
console.log('=== preparing ' + files.length + ' anchors: ' + SRC + ' -> ' + DST + ' ===');
console.log('    target ' + CANVAS_W + 'x' + CANVAS_H + ', product preserved, edges smeared');

for (const name of files) {
  const src = path.join(SRC, name);
  const dst = path.join(DST, name);
  const d = dims(src);
  const full = rawRgb(src, d.w, d.h);
  const colourBox = productBox(full, d.w, d.h);
  const structBox = structureBox(full, d.w, d.h);
  if (!colourBox && !structBox) { bad(name + ': no product pixels found'); continue; }
  // The crop must contain EVERYTHING: the union of the colour box and the
  // structure box, so neither test can cut a part off.
  const box = {
    x0: Math.min(colourBox ? colourBox.x0 : 1e9, structBox ? structBox.x0 : 1e9),
    y0: Math.min(colourBox ? colourBox.y0 : 1e9, structBox ? structBox.y0 : 1e9),
    x1: Math.max(colourBox ? colourBox.x1 : -1, structBox ? structBox.x1 : -1),
    y1: Math.max(colourBox ? colourBox.y1 : -1, structBox ? structBox.y1 : -1),
  };
  box.w = box.x1 - box.x0 + 1;
  box.h = box.y1 - box.y0 + 1;
  // The PRODUCT proper, for the distortion check.
  const prod = structBox || colourBox;

  // Expand the box by a margin, clipped to the source image.
  const mx = Math.round(box.w * MARGIN);
  const my = Math.round(box.h * MARGIN);
  const cx0 = Math.max(0, box.x0 - mx);
  const cy0 = Math.max(0, box.y0 - my);
  const cx1 = Math.min(d.w - 1, box.x1 + mx);
  const cy1 = Math.min(d.h - 1, box.y1 + my);
  const cw = cx1 - cx0 + 1;
  const ch = cy1 - cy0 + 1;

  // Scale to fit the canvas WITHOUT distortion.
  const scale = Math.min(CANVAS_W / cw, CANVAS_H / ch);
  const nw = Math.max(2, Math.round((cw * scale) / 2) * 2);
  const nh = Math.max(2, Math.round((ch * scale) / 2) * 2);

  const tmpRaw = path.join('/tmp', 'prep-' + name + '.raw');
  const tmpPng = path.join('/tmp', 'prep-' + name + '.png');
  ffmpeg(['-v', 'error', '-y', '-i', src, '-vf', `crop=${cw}:${ch}:${cx0}:${cy0},scale=${nw}:${nh}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', tmpRaw]);
  const scaled = fs.readFileSync(tmpRaw);

  const canvas = smearToCanvas(scaled, nw, nh, CANVAS_W, CANVAS_H);
  fs.writeFileSync(tmpRaw, canvas);
  ffmpeg(['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${CANVAS_W}x${CANVAS_H}`, '-i', tmpRaw, '-q:v', '2', dst]);

  const dd = dims(dst);
  if (dd.w !== CANVAS_W || dd.h !== CANVAS_H) {
    bad(name + ': output is ' + dd.w + 'x' + dd.h + ', expected ' + CANVAS_W + 'x' + CANVAS_H);
    continue;
  }
  const outBox = structureBox(rawRgb(dst, dd.w, dd.h), dd.w, dd.h) || productBox(rawRgb(dst, dd.w, dd.h), dd.w, dd.h);
  const srcAspect = prod.w / prod.h;
  const outAspect = outBox.w / outBox.h;
  const drift = Math.abs(outAspect - srcAspect) / srcAspect;
  // When the crop kept the WHOLE source frame, the transform was a uniform
  // scale and the smear only added pixels - so nothing could be distorted and
  // the aspect of the frame itself is not a distortion metric. That is the
  // PSU photo: a white-to-grey gradient with no clean white surround, so every
  // row and column reads as "product".
  const wholeFrame = cw >= d.w * 0.99 && ch >= d.h * 0.99;
  console.log('  ' + name.padEnd(12) + ' ' + String(d.w + 'x' + d.h).padEnd(11) +
    ' product ' + String(prod.w + 'x' + prod.h).padEnd(9) + ' aspect ' + srcAspect.toFixed(3) +
    ' -> canvas product ' + String(outBox.w + 'x' + outBox.h).padEnd(9) + ' aspect ' + outAspect.toFixed(3) +
    (wholeFrame ? ' (whole frame kept - uniform scale, no distortion possible)' : ' drift ' + (drift * 100).toFixed(2) + '%'));
  if (!wholeFrame && drift > 0.02) bad(name + ': the product was distorted by ' + (drift * 100).toFixed(2) + '%');
  // The aspect drift also catches CLIPPING: a cut product changes its proportions.
  manifest[name] = {
    source: d.w + 'x' + d.h,
    crop: { w: cw, h: ch, x: cx0, y: cy0 },
    scaled: { w: nw, h: nh },
    bars: { left: Math.floor((CANVAS_W - nw) / 2), top: Math.floor((CANVAS_H - nh) / 2) },
    productAspectSource: Number(srcAspect.toFixed(4)),
    productAspectCanvas: Number(outAspect.toFixed(4)),
  };
}

// Keep the manifest out of public/ - it is build metadata, not an asset.
const manifestDir = fs.existsSync('/app/.local') ? '/app/.local' : DST;
const manifestPath = path.join(manifestDir, 'anchors-manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify({ canvas: CANVAS_W + 'x' + CANVAS_H, anchors: manifest }, null, 2));
console.log('\nmanifest: ' + manifestPath);

console.log(fail ? '\nPREPARE RESULT: ' + fail + ' FAILURE(S)' : '\nPREPARE RESULT: ALL ANCHORS READY (no distortion, product fully inside the canvas)');
process.exit(fail ? 1 : 0);
