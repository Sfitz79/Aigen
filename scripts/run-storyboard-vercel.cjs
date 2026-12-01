const fs = require('fs');
const crypto = require('crypto');

const envPath = 'C:\\Users\\simon\\OneDrive\\PCTECHGUY\\aigen\\.env.local';
const raw = fs.readFileSync(envPath, 'utf8');
const env = {};
for (const line of raw.split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}

const BASE = 'https://aigen.pctechguy.app';
const PASSWORD = env.AUTH_PASSWORD;

const STORYBOARD = `Title \u2014 FrostByte XT launch
Scene 1 (0-5s):
Shot: Slow push-in on the FrostByte XT tower, RGB lighting breathing, dark studio
Text Overlay: Built for 1440p, ready for anything
Scene 2 (5-10s):
Shot: Close-up of the GPU and cables, hands closing the tempered-glass side panel
Text Overlay: Hand-built and tested in the UK
Scene 3 (10-15s):
Shot: Wide shot, the finished PC on a desk with a game running, camera drifts past
Text Overlay: From \u00A31,299 \u2014 free build and 2-year warranty
Scene 4 (15-20s):
Shot: Side panel removed, internal fans spinning, close-up of RAM modules
Text Overlay: Premium components, endless configurability
Scene 5 (20-25s):
Shot: Camera swoops over the motherboard, CPU cooler illuminated
Text Overlay: UK assembled, rigorously tested
Scene 6 (25-30s):
Shot: Hands picking up the gaming mouse, PC case in the background
Text Overlay: Built for gamers, by gamers
Scene 7 (30-35s):
Shot: Low-angle shot of the tower, side panel LED pulseing rhythmically
Text Overlay: Power and performance combined
Scene 8 (35-40s):
Shot: Close-up of the screen showing a game loading, PC tower in the foreground
Text Overlay: Ready for the next level
Scene 9 (40-45s):
Shot: Wide shot of the desk setup, keyboard and mouse, PC central
Text Overlay: Your desk, your rules
Scene 10 (45-50s):
Shot: The PC tower with the side panel off, highlighting the watercooling loop
Text Overlay: Edited for enthusiasts, tuned for victory
Scene 11 (50-55s):
Shot: The completed setup, game running in full glory, camera pulls back
Text Overlay: From \u00A31,299 \u2014 free build and 2-year warranty
Voiceover Script: Meet the FrostByte XT. Built for 1440p, and ready for anything. Hand-built, tested, and backed by a two-year warranty. Yours from twelve ninety-nine. From intense gaming sessions to creative projects, this PC handles it all with ease. With free delivery and a two-year warranty, your dream rig is just a few clicks away. Experience the perfect blend of power, style, and reliability \u2014 only at pctechguyonline.com.
Music Style: Confident cinematic tech, warm synths, steady build, no vocals
Brand Line: pctechguyonline.com`;

(async () => {
  // 1. Identify what serves the host
  const health = await fetch(`${BASE}/api/health`);
  console.log('=== HOST IDENTITY ===');
  console.log('health status:', health.status);
  const hdrs = {};
  for (const [k, v] of health.headers) hdrs[k] = v;
  console.log(JSON.stringify(hdrs, null, 2));
  console.log('VERCEL on host:', hdrs['x-vercel-id'] ? 'YES (Vercel)' : 'NO');
  console.log('cloudflare on host:', hdrs['cf-ray'] ? 'YES (Cloudflare/tunnel)' : 'NO');

  // 2. Login -> session cookie
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  const setCookie = login.headers.get('set-cookie') || '';
  const cookieMatch = setCookie.match(/aigen_session=([^;]+)/);
  if (!cookieMatch) {
    console.log('LOGIN FAILED, no cookie. status', login.status);
    process.exit(1);
  }
  const cookie = `aigen_session=${cookieMatch[1]}`;
  console.log('\n=== LOGIN OK ===  cookie length:', cookieMatch[1].length);

  // 3. Run the 11-scene / 55s acceptance storyboard
  console.log('\n=== POST /api/advert/run (mode=storyboard, steps=20) ===');
  const run = await fetch(`${BASE}/api/advert/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookie },
    body: JSON.stringify({
      mode: 'storyboard',
      storyboard: STORYBOARD,
      steps: 20,
      size: '1344x768',
      sceneImages: [],
    }),
  });
  const runText = await run.text();
  console.log('status:', run.status);
  console.log('body:', runText.slice(0, 2000));
  try {
    const j = JSON.parse(runText);
    if (j.jobId) {
      fs.writeFileSync('C:\\Users\\simon\\OneDrive\\PCTECHGUY\\aigen\\.local\\storyboard-job.json',
        JSON.stringify({ jobId: j.jobId, cookie, started: new Date().toISOString() }, null, 2));
      console.log('\nJOB ID SAVED:', j.jobId);
    }
  } catch {}
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
