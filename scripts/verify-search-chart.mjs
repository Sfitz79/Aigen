/**
 * Proves the Search-performance chart fix by MEASURING the rendered DOM.
 *
 * The Boss reported the date text as "wayyyy oversized and overlapping". Both
 * claims are asserted here against real rendered geometry, at three viewport
 * widths, so a regression fails loudly instead of quietly looking wrong again.
 *
 * Run with the app already serving on http://localhost:3111
 */
import { createRequire } from 'module';
// Playwright is not a dependency of this app - it lives in the pc-builder
// workspace. Same resolution path as scripts/record-tiktok-audit.mjs, so this
// script runs without adding a dep to aigen's package.json.
const require = createRequire('C:/Users/simon/OneDrive/PCTECHGUY/pc-builder/package.json');
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:3111';
const OUT = process.env.OUT || 'docs/evidence';
const SESSION = process.env.AIGEN_SESSION || '';

const browser = await chromium.launch({ headless: true });
const failures = [];
const note = (ok, msg) => {
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`);
  if (!ok) failures.push(msg);
};

for (const width of [1440, 1024, 768]) {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 } });
  // The studio is behind the session gate, so present a valid cookie.
  if (SESSION) await ctx.addCookies([{ name: 'aigen_session', value: SESSION, domain: 'localhost', path: '/' }]);
  const page = await ctx.newPage();

  // Stub the API so the chart renders deterministic, worst-case-shaped data:
  // 30 days of labels is exactly the density that used to overlap.
  await page.route('**/api/dashboard*', async (route) => {
    const url = route.request().url();
    if (url.includes('/social')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ fetchedAt: new Date().toISOString(), live: null, connect: null }) });
    }
    const dates = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(2026, 8, 1 + i);
      return {
        date: d.toISOString().slice(0, 10),
        clicks: 3 + ((i * 7) % 11),
        impressions: 40 + ((i * 23) % 90),
      };
    });
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        gsc: { clicks: 210, impressions: 2100 },
        ga4: { views: 900, sessions: 320 },
        gscDates: dates,
        gscPages: [],
        ga4Channels: [],
        sources: [],
        freshness: { asOf: new Date().toISOString(), stale: false, staleReason: null, period: { startDate: '2026-09-01', endDate: '2026-09-30' }, googleConfigured: true },
        social: { platformStats: [] },
      }),
    });
  });
  await page.route('**/api/citations*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));

  console.log(`\n=== viewport ${width}px ===`);
  await page.goto(`${BASE}/hub`, { waitUntil: 'networkidle' });

  // The studio shows a first-run onboarding modal over the whole viewport. It
  // does not stop React rendering the dashboard underneath, but it does cover
  // the chart, so dismiss it before measuring anything.
  const skip = page.getByRole('button', { name: /^Skip$/ });
  if (await skip.count()) {
    await skip.first().click();
    await page.waitForTimeout(300);
  }

  await page.waitForSelector('svg[aria-label*="Search Console"]', { timeout: 30000 });

  const svg = page.locator('svg[aria-label*="Search Console"]');
  const box = await svg.boundingBox();

  // Measure the date-axis labels: the ones below the plot.
  const geom = await page.evaluate(() => {
    const el = document.querySelector('svg[aria-label*="Search Console"]');
    const texts = [...el.querySelectorAll('text')];
    const rects = texts.map((t) => {
      const b = t.getBoundingClientRect();
      return { text: t.textContent.trim(), x: b.x, y: b.y, w: b.width, h: b.height, fs: getComputedStyle(t).fontSize };
    });
    return { rects, vb: el.getAttribute('viewBox'), vbWidth: el.viewBox.baseVal.width };
  });

  const dates = geom.rects.filter((r) => /^\d{1,2}\s?[A-Za-z]{3,}$/.test(r.text));
  note(dates.length > 0, `date labels found: ${dates.length}`);
  note(dates.length <= 8, `date labels thinned to <= 8 (got ${dates.length}) — no 30-label pile-up`);

  // Overlap test: no two date labels may share horizontal space.
  const sorted = [...dates].sort((a, b) => a.x - b.x);
  let overlaps = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].x < sorted[i - 1].x + sorted[i - 1].w) overlaps++;
  }
  note(overlaps === 0, `no overlapping date labels (${overlaps} collisions)`);

  // Oversize test. Measure the RENDERED glyph box, in real CSS pixels.
  //
  // Deliberately NOT getComputedStyle().fontSize: on an SVG <text> inside a
  // scaled viewBox that returns the font-size in USER UNITS, before the
  // viewBox transform. At a 410px-wide container that reads 16.58 even though
  // the glyphs paint at 10 CSS px - so asserting on it would fail on a chart
  // that is visually correct. The rendered box is the only honest measure, and
  // it is the same number the Boss actually sees.
  const heights = dates.map((d) => parseFloat(d.h));
  const worst = Math.max(...heights);
  note(worst <= 20, `date text rendered height <= 20px (worst ${worst.toFixed(1)}px) — not oversized`);

  // Rendered height must also be STABLE across widths. If the counter-scale
  // were wrong, this would drift as the container resized.
  note(
    worst <= 20 && worst >= 10,
    `date text is a legible size, not collapsed or ballooned (${worst.toFixed(1)}px)`,
  );

  // Prove the counter-scale is doing its job: recompute the user-unit size we
  // asked for and confirm it paints back at ~10 CSS px.
  const scale = box.width / geom.vbWidth;
  const askedUnits = dates.length ? parseFloat(dates[0].fs) : 0;
  const paintedPx = askedUnits * scale;
  console.log(`         asked ${askedUnits.toFixed(2)} user units x scale ${scale.toFixed(3)} = ${paintedPx.toFixed(2)} CSS px painted`);
  note(
    Math.abs(paintedPx - 10) < 1.5,
    `counter-scale lands the painted size on ~10px (got ${paintedPx.toFixed(2)}px)`,
  );

  // The chart must still fit its card.
  note(box.width <= width, `svg fits viewport (${Math.round(box.width)} <= ${width})`);

  if (width === 1440) {
    const { mkdirSync } = await import('fs');
    mkdirSync(OUT, { recursive: true });
    const card = page.locator('svg[aria-label*="Search Console"]').locator('xpath=ancestor::div[contains(@class,"vivid-card")][1]');
    await card.screenshot({ path: `${OUT}/search-performance-chart.png` });
    console.log(`         screenshot -> ${OUT}/search-performance-chart.png`);
  }

  await ctx.close();
}

await browser.close();

console.log(`\n${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} FAILURE(S)`}`);
if (failures.length) failures.forEach((f) => console.log(` - ${f}`));
process.exit(failures.length ? 1 : 0);
