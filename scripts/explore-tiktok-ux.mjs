// Exploratory pass for the TikTok UX audit recording.
// Purpose: learn the REAL selectors and labels on the login page and the Social
// panel, rather than assuming them. Nothing here publishes anything.
//
// Run:  node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/explore-tiktok-ux.mjs

import { createRequire } from 'module';
import { readFileSync, mkdirSync } from 'fs';

// Resolve Playwright out of pc-builder's node_modules rather than adding a second
// copy of the browser driver to this project.
const require = createRequire(
  'C:/Users/simon/OneDrive/PCTECHGUY/pc-builder/package.json'
);
const { chromium } = require('playwright');

const BASE = 'http://localhost:3000';
const OUT = 'C:/Users/simon/AppData/Local/Temp/opencode/pctg-audit';
mkdirSync(OUT, { recursive: true });

// Password is read from the gitignored local env and never logged.
const env = readFileSync('C:/Users/simon/OneDrive/PCTECHGUY/aigen/.env.local', 'utf8');
const m = env.match(/^AUTH_PASSWORD=(.+)$/m);
if (!m) { console.error('AUTH_PASSWORD not found in .env.local'); process.exit(1); }
const PASSWORD = m[1].trim();

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
});
const page = await ctx.newPage();

async function dump(label) {
  console.log(`\n===== ${label} =====`);
  console.log('url:', page.url());
  console.log('title:', await page.title());
  const heads = await page.locator('h1,h2,h3').allInnerTexts().catch(() => []);
  console.log('headings:', JSON.stringify(heads.filter(Boolean).slice(0, 14)));
  const btns = await page.locator('button').allInnerTexts().catch(() => []);
  console.log('buttons:', JSON.stringify(btns.map(s => s.trim().slice(0, 40)).filter(Boolean).slice(0, 24)));
  const fields = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('input,select,textarea').forEach(el => {
      const id = el.id || '';
      const name = el.getAttribute('name') || '';
      const type = el.getAttribute('type') || el.tagName.toLowerCase();
      const lbl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
      const near = el.closest('label') || (el.parentElement?.querySelector('label'));
      out.push({
        type,
        id,
        name,
        checked: el.checked === true,
        label: (lbl?.innerText || near?.innerText || '').trim().slice(0, 60),
        opts: el.tagName === 'SELECT' ? [...el.options].map(o => o.text.trim().slice(0, 30)) : undefined,
      });
    });
    return out;
  });
  console.log('fields:');
  for (const f of fields) console.log('   ', JSON.stringify(f));
}

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(1200);
await dump('LOGIN PAGE');

// Log in with whatever the form actually offers.
const pw = page.locator('input[type=password]').first();
if (await pw.count()) {
  await pw.fill(PASSWORD);
  const submit = page.locator('button[type=submit]').first();
  if (await submit.count()) await submit.click();
  else await page.keyboard.press('Enter');
  await page.waitForTimeout(4000);
}
console.log('\nafter login url:', page.url());

await page.goto(`${BASE}/social`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(4500);
await dump('SOCIAL PANEL');

// Where is TikTok in this panel?
const tt = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('*').forEach(el => {
    if (el.children.length === 0) {
      const t = (el.textContent || '').trim();
      if (/tiktok/i.test(t) && t.length < 80) out.push({ tag: el.tagName, text: t });
    }
  });
  return out.slice(0, 20);
});
console.log('\ntiktok mentions:', JSON.stringify(tt, null, 1));

// Text of the whole panel, trimmed, so the audit copy can be matched to reality.
const bodyText = await page.evaluate(() => (document.body.innerText || '').slice(0, 4000));
console.log('\n----- SOCIAL PANEL TEXT -----\n' + bodyText);

await ctx.close();
await browser.close();
console.log('\nvideo dir:', OUT);

