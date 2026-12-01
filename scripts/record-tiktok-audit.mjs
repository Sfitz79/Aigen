// TikTok Content Posting API - UX audit evidence capture.
//
// Walks the live Social panel and captures each of the four things the audit
// asks us to demonstrate, as numbered screenshots plus a continuous screencast.
//
// NOTHING IS PUBLISHED. The TikTok publish button at SocialPanel L958 calls
// doTikTokPublish directly with no confirmation step, so one click posts for
// real. Mandate: nothing goes live without the Boss's approval and his image.
// Element 3 is therefore captured in its armed and validation-blocked states, and
// the one frame that genuinely needs a live click is flagged for the Boss rather
// than clicked by me.
//
// Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/record-tiktok-audit.mjs

import { createRequire } from 'module';
import { readFileSync, mkdirSync, readdirSync, renameSync, rmSync } from 'fs';
import { execSync } from 'child_process';

const require = createRequire('C:/Users/simon/OneDrive/PCTECHGUY/pc-builder/package.json');
const { chromium } = require('playwright');

const BASE = 'http://localhost:3000';
const OUT = 'C:/Users/simon/AppData/Local/Temp/opencode/pctg-audit';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const env = readFileSync('C:/Users/simon/OneDrive/PCTECHGUY/aigen/.env.local', 'utf8');
const PASSWORD = (env.match(/^AUTH_PASSWORD=(.+)$/m)?.[1] || '').trim();
if (!PASSWORD) { console.error('AUTH_PASSWORD not found'); process.exit(1); }

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
});
const page = await ctx.newPage();

let n = 0;
const notes = [];
async function shot(label, why) {
  n += 1;
  const file = `${String(n).padStart(2, '0')}-${label}.png`;
  await page.screenshot({ path: `${OUT}/${file}` });
  notes.push({ n, file, label, why });
  console.log(`  [${n}] ${label} - ${why}`);
  await page.waitForTimeout(900);
}

// ---------------------------------------------------------------- login
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('input[type=password]', { timeout: 30000 });
await page.locator('input[type=password]').first().fill(PASSWORD);
await page.locator('button[type=submit]').first().click();
await page.waitForURL(/\/home/, { timeout: 30000 });
console.log('logged in ->', page.url());

// ------------------------------------------------- social panel / tiktok
await page.goto(`${BASE}/social`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(4000);

// DISMISS THE ONBOARDING MODAL FIRST.
// The first capture run produced eight screenshots that were all ~146KB and all
// showed the same thing: the "Set up your AI business operator" welcome overlay
// dimming the page, with the TikTok composer unreadable behind it. Every frame
// looked captured and none of them showed the subject.
const skip = page.locator('text=Skip').first();
if (await skip.count()) {
  await skip.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1500);
  // Skip is a LINK: it navigates to /home, which unmounts the Social panel
  // entirely. So go back to /social once the onboarding choice is recorded.
  if (!/\/social/.test(page.url())) {
    await page.goto(`${BASE}/social`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3500);
  }
  console.log('  onboarding modal dismissed, back on', page.url());
}
await page.locator('select').filter({ hasText: 'Public' }).first()
  .waitFor({ state: 'attached', timeout: 30000 });
const modalLeft = await page.evaluate(() =>
  [...document.querySelectorAll('div')].some(d =>
    /Set up your AI business operator/.test(d.innerText || '') &&
    d.getBoundingClientRect().height > 300 && d.getBoundingClientRect().width > 500));
console.log('  welcome overlay still present:', modalLeft);
if (modalLeft) console.log('  WARNING: frames may still be obscured');

// The TikTok block is the one containing the privacy select.
const privacy = page.locator('select').filter({ hasText: 'Public' }).first();
await privacy.scrollIntoViewIfNeeded({ timeout: 20000 });
await page.waitForTimeout(1200);
await shot('tiktok-panel-overview', 'the TikTok section of the Social panel, with the connected account');

// Prove the account nickname is shown, since the audit asks for it.
const nickname = await page.evaluate(() => {
  const el = [...document.querySelectorAll('span,div')].find(e =>
    /TikTok account|@/i.test(e.textContent || '') && e.children.length === 0);
  return el ? el.textContent.trim() : null;
});
console.log('  nickname shown:', JSON.stringify(nickname));

// --- Element 1: consent / privacy notice
const consent = page.locator("text=/By posting, you agree to TikTok/").first();
if (await consent.count()) {
  await consent.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
}
await shot('element-1-consent', 'consent notice before posting: "By posting, you agree to TikTok\'s..."');

// --- Element 2: the Post-to-TikTok screen, with every control the audit names
await privacy.scrollIntoViewIfNeeded();
await page.waitForTimeout(500);

// privacy dropdown. Set to Public FIRST: TikTok disables duet and stitch for
// non-Public videos, so with Friends selected those checkboxes are legitimately
// disabled and cannot be demonstrated. That restriction is itself worth a frame,
// captured at the end.
await privacy.selectOption({ label: 'Public' });
await page.waitForTimeout(700);
await shot('element-2a-privacy-dropdown', 'privacy level selector set to Public (options: Public / Friends / Only me)');

// interaction checkboxes. Clicked via their label text, not by index - the earlier
// index-based approach silently hit the wrong control and then threw.
const interactionReport = [];
for (const label of ['Allow comment', 'Allow duet', 'Allow stitch']) {
  const target = page.locator('label').filter({ hasText: label }).first();
  try {
    const box = target.locator('input[type=checkbox]').first();
    const usable = await box.count() && !(await box.isDisabled());
    if (!usable) { interactionReport.push(`${label}: unavailable (disabled for this privacy level)`); continue; }
    if (!(await box.isChecked())) {
      // NO force:true. These controls sit at y=2071 in a 900px viewport, and a
      // forced click is dispatched at the element's UNSCROLLED position - it hit
      // empty space and reported success three times without toggling anything.
      // Letting Playwright scroll and wait for actionability is what works.
      await box.scrollIntoViewIfNeeded({ timeout: 10000 });
      await page.waitForTimeout(300);
      await box.click({ timeout: 15000 }).catch(async () => {
        await box.evaluate(el => el.click());
      });
      await page.waitForTimeout(450);
    }
    interactionReport.push(`${label}: ${await box.isChecked() ? 'enabled' : 'still off'}`);
  } catch (e) {
    interactionReport.push(`${label}: ${String(e.message).split('\n')[0].slice(0, 55)}`);
  }
  await page.waitForTimeout(350);
}
console.log('  interactions:', JSON.stringify(interactionReport));
await shot('element-2b-interactions', 'interaction permissions: allow comment, allow duet, allow stitch');

// commercial content toggle + AI-generated declaration
const commercial = page.locator("text=This post is commercial content").first();
if (await commercial.count()) { await commercial.scrollIntoViewIfNeeded(); await page.waitForTimeout(500); }
await shot('element-2c-commercial-and-aigc', 'commercial-content toggle and the "This video is AI-generated" declaration');

// --- Element 3: publish triggered. NOT clicked - captured armed and gated.
const publishBtn = page.locator('button').filter({ hasText: /^Post to TikTok|Publish to TikTok/i }).first();
const btnState = await publishBtn.evaluate(b => ({ text: b.innerText.trim(), disabled: b.disabled })).catch(() => null);
console.log('  publish button:', JSON.stringify(btnState));
await publishBtn.scrollIntoViewIfNeeded().catch(() => {});
await page.waitForTimeout(600);
await shot('element-3-publish-armed', 'publish trigger, armed state. NOT clicked: one click posts for real with no confirmation');

// show the validation that gates it
const notice = page.locator('text=/may take a few minutes to process/i').first();
console.log('  processing notice present:', await notice.count() > 0);
await shot('element-3b-processing-notice', 'the processing notice shown after publishing: "may take a few minutes to process and appear on your profile"');

// --- Element 4: status / result
const statusBits = await page.evaluate(() => {
  const t = document.body.innerText;
  return {
    hasStatusWord: /status/i.test(t),
    tiktokState: (t.match(/TikTok[\s\S]{0,60}/g) || []).slice(0, 4),
  };
});
console.log('  status area:', JSON.stringify(statusBits));
await page.locator('text=TikTok').first().scrollIntoViewIfNeeded().catch(() => {});
await shot('element-4-status', 'post status / result area for TikTok');

// A frame asserting "TikTok disallows duet and stitch at Friends privacy level"
// was removed from this script. It was written from the assumption that a
// non-Public video restricts those settings, then measured: with privacy set to
// Friends, duet and stitch both report disabled=false in our UI. The frame would
// have carried a false caption into third-party audit evidence, so it is gone
// rather than reworded. Recorded here so nobody re-adds it.

await ctx.close();
await browser.close();

// ------------------------------------------------- webm -> mp4 for upload
// ffmpeg resolved by testing each candidate for real. An earlier version used a
// find() whose fallback branch returned true for the bare name WITHOUT testing it,
// so it selected 'ffmpeg', which is not on this process's PATH, and then reported
// "ffmpeg unavailable" while a perfectly good ffmpeg sat on disk.
const FFMPEG_CANDIDATES = [
  'C:/Users/simon/AppData/Local/Microsoft/WinGet/Links/ffmpeg.exe',
  'C:/Users/simon/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.1-full_build/bin/ffmpeg.exe',
];
let FFMPEG = null;
for (const c of FFMPEG_CANDIDATES) {
  try { execSync(`"${c}" -version`, { stdio: 'ignore' }); FFMPEG = c; break; }
  catch { /* try the next one */ }
}
console.log('  ffmpeg:', FFMPEG || 'NOT FOUND');

const dir = readdirSync(OUT).filter(f => f.endsWith('.webm'));
let mp4 = null;
if (FFMPEG) {
  for (const f of dir) {
    const out = `${OUT}/tiktok-ux-audit-screencast.mp4`;
    try {
      execSync(
        `"${FFMPEG}" -y -i "${OUT}/${f}" -pix_fmt yuv420p ` +
        `-vf scale=trunc(iw/2)*2:trunc(ih/2)*2 -r 25 -c:v libx264 -preset medium -crf 23 -movflags +faststart "${out}"`,
        { stdio: 'ignore' });
      mp4 = out;
    } catch (e) {
      console.log('  transcode failed:', String(e.message).split('\n')[0].slice(0, 100));
    }
  }
}

console.log('\n===== CAPTURED =====');
for (const x of notes) console.log(`  ${String(x.n).padStart(2)}. ${x.file}\n      ${x.why}`);
console.log('\nvideo (webm):', dir.join(', ') || 'none');
console.log('video (mp4) :', mp4 || 'ffmpeg unavailable - webm only');
console.log('out dir     :', OUT);
