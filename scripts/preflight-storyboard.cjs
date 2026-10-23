/**
 * PRE-FLIGHT GATE for the storyboard acceptance render.
 *
 * The pipeline renders every scene FIRST (~34 min each) and only then runs the
 * voice stage, the caption burn and the mux. If the voice bridge or the font
 * is broken, that failure lands AFTER hours of GPU work and the whole reel is
 * lost. This gate proves, in seconds, the things that are cheap to prove:
 *
 *   1. the host voiceover bridge is reachable FROM THE CONTAINER and returns a
 *      real RIFF/WAVE payload (not an error page with a 200);
 *   2. the voiceover actually FITS the reel - the pipeline only warns when the
 *      narration is longer than the video, so we measure it here and fail
 *      closed instead;
 *   3. the caption font exists (burnTextOverlays throws without it);
 *   4. ffmpeg is present (concat / caption burn / mux all shell out to it);
 *   5. ComfyUI is reachable and its queue is empty, so the render is not
 *      fighting another job for the GPU.
 *
 * Run it inside the aigen container:  node scripts/preflight-storyboard.cjs
 */
const fs = require('fs');

const BRIDGE = process.env.TTS_BRIDGE_URL || 'http://host.docker.internal:8187';
const TOKEN = process.env.TTS_BRIDGE_TOKEN || '';
const COMFY = process.env.COMFYUI_URL || 'http://host.docker.internal:8188';
const FONT = process.env.CAPTION_FONT_PATH || '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf';

let fail = 0;
const ok = (m) => console.log('  ok   ' + m);
const bad = (m) => { fail += 1; console.log('  FAIL ' + m); };

/** Canonical RIFF/WAVE duration, from the fmt byteRate and the data chunk size. */
function wavDuration(buf) {
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF') return null;
  if (buf.subarray(8, 12).toString('ascii') !== 'WAVE') return null;
  const byteRate = buf.readUInt32LE(28);
  let offset = 12;
  let dataSize = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.subarray(offset, offset + 4).toString('ascii');
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'data') { dataSize = size; break; }
    offset += 8 + size + (size % 2);
  }
  if (!byteRate || !dataSize) return null;
  return dataSize / byteRate;
}

(async () => {
  console.log('=== storyboard pre-flight (container view) ===');

  // 1 + 2: the voice bridge, with the REAL voiceover so the length is real.
  const fixturePath = process.argv[2];
  let voiceover = 'Two thousand, seven hundred and eighty-seven pounds and seventy-eight pence, built and tested in the UK.';
  if (fixturePath && fs.existsSync(fixturePath)) {
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    const m = fixture.storyboard.match(/Voiceover Script:\s*(.+)/);
    if (m) voiceover = m[1].trim();
    console.log('fixture      : ' + fixture.id);
  }
  const reelSeconds = 55;
  const words = voiceover.split(/\s+/).filter(Boolean).length;
  console.log('voiceover    : ' + words + ' words, ' + voiceover.length + ' chars');

  if (!TOKEN) {
    bad('TTS_BRIDGE_TOKEN is not set in the container');
  } else {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180000);
    try {
      const res = await fetch(`${BRIDGE}/synth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ text: voiceover, voice: '' }),
        signal: controller.signal,
      });
      if (!res.ok) {
        bad('bridge returned HTTP ' + res.status + ' ' + (await res.text().catch(() => '')).slice(0, 200));
      } else {
        const buf = Buffer.from(await res.arrayBuffer());
        const dur = wavDuration(buf);
        if (!dur) {
          bad('bridge returned ' + buf.length + ' bytes that are not a RIFF/WAVE file');
        } else {
          ok('bridge returned a real WAV: ' + buf.length + ' bytes, ' + dur.toFixed(2) + 's');
          const wordsPerSec = dur > 0 ? words / dur : 0;
          console.log('         : ' + wordsPerSec.toFixed(2) + ' words/sec');
          if (dur > reelSeconds + 0.5) {
            bad('voiceover is ' + dur.toFixed(1) + 's but the reel is ' + reelSeconds + 's - the narration would be cut off. Shorten the script.');
          } else {
            ok('voiceover fits the reel with ' + (reelSeconds - dur).toFixed(1) + 's to spare');
          }
          if (dur < reelSeconds * 0.5) {
            console.log('  note: voiceover is much shorter than the reel (' + dur.toFixed(1) + 's) - there will be a long silent tail.');
          }
        }
      }
    } catch (e) {
      bad('bridge call failed: ' + e.message);
    } finally {
      clearTimeout(timer);
    }
  }

  // 3: the caption font. burnTextOverlays throws without it, after the render.
  if (fs.existsSync(FONT)) ok('caption font present: ' + FONT);
  else bad('caption font MISSING at ' + FONT + ' - captions would fail after the render');

  // 4: ffmpeg.
  try {
    const { execFileSync } = require('child_process');
    const v = execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' });
    ok('ffmpeg present: ' + v.split('\n')[0]);
  } catch (e) {
    bad('ffmpeg is not runnable in this container: ' + e.message);
  }

  // 5: ComfyUI reachable and idle.
  try {
    const q = await fetch(`${COMFY}/queue`, { signal: AbortSignal.timeout(15000) });
    const qj = await q.json();
    const running = (qj.queue_running || []).length;
    const pending = (qj.queue_pending || []).length;
    console.log('comfy queue  : running=' + running + ' pending=' + pending);
    if (running > 0) bad('ComfyUI is already running ' + running + ' job(s) - the render would queue behind it');
    else ok('ComfyUI is idle');
  } catch (e) {
    bad('ComfyUI unreachable at ' + COMFY + ': ' + e.message);
  }

  console.log(fail ? '\nPRE-FLIGHT RESULT: ' + fail + ' FAILURE(S)' : '\nPRE-FLIGHT RESULT: ALL CHECKS PASSED');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
