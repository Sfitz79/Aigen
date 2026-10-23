/**
 * Storyboard acceptance runner.
 *
 * The storyboard itself lives in ONE place - scripts/fixtures/<id>-storyboard.json -
 * so the acceptance render and the manual test harness can never drift apart
 * again (the FrostByte XT fixture used to be copy-pasted into two files, which
 * is how a fictional product and a fictional price survived into a live render).
 *
 * Usage:
 *   node scripts/run-storyboard-acceptance.cjs              full reel (11 scenes, 55 s)
 *   node scripts/run-storyboard-acceptance.cjs --preflight  one scene, 3 s, to prove the chain
 *   node scripts/run-storyboard-acceptance.cjs --dry         validate + print, submit nothing
 *
 * The fixture is validated by scripts/validate-storyboard-fixture.mjs FIRST, so a
 * malformed storyboard fails in seconds instead of after hours of GPU time.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE = path.join(ROOT, 'scripts', 'fixtures', 'apex-4k-3-storyboard.json');
const BASE = 'http://localhost:3000';

const args = process.argv.slice(2);
const PREFLIGHT = args.includes('--preflight');
const DRY = args.includes('--dry');

function readEnv(file) {
  const env = {};
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return env; }
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

(async () => {
  // 1. Validate the fixture with the real parser before touching the GPU.
  console.log('=== validating fixture ===');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'validate-storyboard-fixture.mjs')], { stdio: 'inherit' });

  const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  let storyboard = fixture.storyboard;
  let sceneImages = fixture.sceneImages;

  if (PREFLIGHT) {
    // One scene, 3 s (73 frames - the length measured at 31.7 dB keyframe PSNR),
    // with the real GPU anchor. Proves anchor resolution, the i2v upload, the
    // render, the download, normalisation, the caption burn, the voice and the mux.
    const lines = storyboard.split('\n');
    const first = (re) => lines.find((l) => re.test(l));
    const shot = first(/^Shot:/);
    const overlay = first(/^Text Overlay:/);
    const voice = first(/^Voiceover Script:/);
    const music = first(/^Music Style:/);
    const brand = first(/^Brand Line:/);
    if (!shot || !overlay || !voice) {
      console.log('ABORT: the fixture does not contain the lines the pre-flight needs.');
      process.exit(1);
    }
    // A short opening line, so the 3 s test clip is not a truncated narration.
    const shortVoice = voice.replace(/^Voiceover Script:\s*/, '').split(/(?<=\.)\s/)[0];
    storyboard = [
      'Scene 1 (0-3s):',
      shot,
      overlay,
      'Voiceover Script: ' + shortVoice,
      music,
      brand,
    ].filter(Boolean).join('\n');
    sceneImages = [{ scene: 1, url: '/uploads/anchors/gpu.jpg' }];
    console.log('\n=== PRE-FLIGHT: 1 scene, 3 s, 20 steps, gpu anchor ===');
  }

  // 2. The anchors must exist INSIDE the container, which is where the render runs.
  console.log('\n=== anchor check inside aigen_app ===');
  const missing = [];
  for (const img of sceneImages) {
    const name = img.url.replace(/^\/uploads\//, '');
    try {
      execSync(`docker exec aigen_app test -f /app/public/uploads/${name}`, { stdio: 'ignore' });
      console.log('  ok   ' + img.url);
    } catch {
      missing.push(img.url);
      console.log('  FAIL ' + img.url + ' is not in the container');
    }
  }
  if (missing.length) {
    console.log('ABORT: ' + missing.length + ' anchor(s) missing from the container.');
    process.exit(1);
  }

  // 3. Auth.
  const env = readEnv(path.join(ROOT, '.env.local'));
  let password = env.AUTH_PASSWORD;
  try {
    const c = execSync('docker exec aigen_app printenv AUTH_PASSWORD', { encoding: 'utf8' }).trim();
    if (c) { password = c; console.log('\npassword source: container'); }
  } catch { console.log('\npassword source: host .env.local'); }

  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const setCookie = login.headers.get('set-cookie') || '';
  const m = setCookie.match(/aigen_session=([^;]+)/);
  if (!m) {
    console.log('LOGIN FAILED status', login.status, (await login.text()).slice(0, 300));
    process.exit(1);
  }
  const cookie = `aigen_session=${m[1]}`;
  console.log('login OK against the self-hosted studio');

  const body = {
    mode: 'storyboard',
    storyboard,
    steps: 20,
    size: '1344x768',
    sceneImages,
    music: false,
  };

  console.log('\n=== request ===');
  console.log('scenes      : ' + sceneImages.length);
  console.log('steps       : 20 (the measured i2v lock point)');
  console.log('size        : 1344x768');
  console.log('music       : false');
  console.log('storyboard  :\n' + storyboard.split('\n').map((l) => '    ' + l).join('\n'));

  if (DRY) {
    console.log('\nDRY RUN - nothing submitted.');
    return;
  }

  const run = await fetch(`${BASE}/api/advert/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });
  const runText = await run.text();
  console.log('\nadvert/run status:', run.status, runText.slice(0, 600));
  let j = null;
  try { j = JSON.parse(runText); } catch {}
  if (j && j.jobId) {
    const jobFile = path.join(ROOT, '.local', 'storyboard-job.json');
    fs.mkdirSync(path.dirname(jobFile), { recursive: true });
    fs.writeFileSync(jobFile, JSON.stringify({
      jobId: j.jobId, cookie, base: BASE,
      started: new Date().toISOString(),
      mode: PREFLIGHT ? 'preflight' : 'acceptance',
      fixture: fixture.id,
      scenes: sceneImages.length,
      steps: 20,
    }, null, 2));
    console.log('JOB ID:', j.jobId);
    console.log('poll with: node scripts/poll-storyboard.cjs');
  } else {
    console.log('NO JOB ID - the request was refused. Nothing is rendering.');
    process.exit(1);
  }
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
