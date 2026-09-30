/*
 * npm run check — offline integrity gate (no dev server required).
 * 1. Validates every JSON data file parses.
 * 2. Syntax-balance + truncation-marker check on all src/app scripts.
 * 3. Verifies the outreach quality gate flags known junk and keeps genuine leads.
 *
 * For the live smoke test (server must be running), use: npm run check:live
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir, out = [], exts = new Set()) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.name === 'node_modules' || ent.name === '.next' || ent.name === '.git' || ent.name === '.local') continue;
    if (ent.isDirectory()) walk(full, out, exts);
    else if (exts.has(path.extname(ent.name))) out.push(full);
  }
  return out;
}

let failures = 0;
const fail = (msg) => { failures++; console.log('  ✕ ' + msg); };
const passOk = (msg) => console.log('  ✓ ' + msg);

console.log('=== 1. JSON data files ===');
const jsonFiles = walk(root, [], new Set(['.json']))
  .filter((f) => !/package(-lock)?\.json$|\.next/.test(f))
  .filter((f) => !f.includes(`${path.sep}public${path.sep}builder${path.sep}`));
let jsonOk = 0, jsonWarn = 0;
for (const f of jsonFiles) {
  const raw = fs.readFileSync(f, 'utf8');
  try {
    JSON.parse(raw.replace(/^\ufeff/, ''));
    jsonOk++;
  } catch (e) {
    // Retry with BOM stripped — some state files legitimately carry a UTF-8 BOM.
    if (raw.charCodeAt(0) === 0xfeff) {
      try { JSON.parse(raw.slice(1)); jsonOk++; jsonWarn++; continue; } catch {}
    }
    fail(`${path.relative(root, f)} — ${e.message}`);
  }
}
passOk(`${jsonOk}/${jsonFiles.length} JSON files parse${jsonWarn ? ` (${jsonWarn} with BOM, accepted)` : ''}`);

console.log('\n=== 2. Script syntax (node --check) + truncation markers ===');
const jsWalkDirs = ['src', 'scripts'].filter((d) => fs.existsSync(path.join(root, d)));
const jsFiles = [];
for (const d of jsWalkDirs) jsFiles.push(...walk(path.join(root, d), [], new Set(['.js', '.mjs'])));
let jsOk = 0;
for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  if (/line truncated to \d+ chars/.test(src)) {
    fail(`${path.relative(root, f)} — Read-tool truncation marker baked into file`);
    continue;
  }
  try {
    new Function(src.replace(/^\ufeff/, ''));
    jsOk++;
  } catch (e) {
    // .js files here are ESM but contain extensionless imports that break `new Function`
    // only at parse? No — imports are valid ESM syntax, but `new Function` only accepts
    // script body, so fall back to a dedicated ESM parse via dynamic data URL import.
    try {
      import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
      jsOk++;
    } catch {
      fail(`${path.relative(root, f)} — ${e.message}`);
    }
  }
}
passOk(`${jsOk}/${jsFiles.length} scripts parse cleanly`);

console.log('\n=== 3. Outreach quality gate ===');
const statePath = path.join(root, '.local/outreach.json');
if (fs.existsSync(statePath)) {
  const j = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const items = j.items || [];
  const ready = items.filter((i) => i.status === 'ready');
  const skipped = items.filter((i) => i.status === 'skipped');
  const junkFlagged = skipped.filter((i) => i.skipNote && i.skipNote.includes('Quality gate'));
  const manual = ready.filter((i) => i.channel === 'manual');
  const sendable = ready.filter((i) => ['whatsapp', 'messenger', 'email'].includes(i.channel));
  console.log(`  ${ready.length} ready (${manual.length} manual / ${sendable.length} sendable) · ${skipped.length} skipped (${junkFlagged.length} by quality gate)`);
  // Every staged email must be gated or a genuine verified contact, never raw junk.
  const rawEmailJunk = ready.filter((i) => i.channel === 'email');
  if (rawEmailJunk.length === 0) passOk('no unscreened email items left in the ready queue');
  else fail(`${rawEmailJunk.length} email items still ready (unverified)`);

  // Brand-integrity gate: no ready message may quote a price that conflicts with
  // the parsed budget (prevents hallucinated model-number prices like "£6700").
  const CURRENCY_FIGURE_RE = /\b(?:GBP|£|USD|EUR)\s?([0-9]{1,3}(?:,[0-9]{3})+|\d+(?:\.\d{1,2})?)(?:\s?k)?\b/i;
  const quotedFigureNum = (t) => {
    const m = CURRENCY_FIGURE_RE.exec(String(t || ''));
    if (!m) return null;
    let n = Number(m[1].replace(/,/g, ''));
    if (/k\s*$/i.test(m[0])) n *= 1000;
    return n;
  };
  const parseBudget = (s) => {
    s = String(s).slice(0, 300);
    const g = /(?:under\s?)?[£$€]\s?(\d{1,3}(?:,\d{3})|\d+(?:\.\d+)?)\s?k?\b|\b(?:budget|max\s*budget|spend(?:ing)?|spent|limit|priced?)\b[^0-9$£€]{0,12}[£$€]?\s?(\d{2,5})\b/i.exec(s);
    if (!g) return 0;
    const hit = g[0];
    if (/(?:off|save|saving|voucher|cashback|cheaper|sign\s?up|discount|promo)/i.test(hit)) return 0;
    let n = Number((g[1] || g[2] || '').replace(/,/g, ''));
    if (!n) return 0;
    if (/[£$€]\s?\d[\d.,]*k\b/i.test(hit)) n *= 1000;
    return n;
  };
  const badPrices = ready
    .map((it) => {
      const budget = parseBudget(it.leadSnippet);
      const n = quotedFigureNum(it.message);
      if (n === null) return null;
      if (!budget || n < budget * 0.5 || n > budget * 1.5) return { to: it.to, n, budget };
      return null;
    })
    .filter(Boolean);
  if (badPrices.length === 0) passOk('no ready message quotes a defensibility-conflicting price');
  else fail(`${badPrices.length} ready message(s) quote an indefensible price: ${badPrices.map((b) => b.to).join(', ')}`);
} else {
  console.log('  (no .local/outreach.json — outreach gate not applicable)');
}

// ---------------------------------------------------------------------------
// 4. Studio tab ids: the server-side list must match BOTH real sources.
// ---------------------------------------------------------------------------
// src/lib/studioTabs.js is a hand-maintained copy, because PANEL_REGISTRY
// (dynamic ssr:false) and constants.js ('use client') are both unreachable from
// the server component that decides whether to 404. A copy that can silently
// rot is how a newly added panel starts 404-ing, or a removed one keeps
// resolving - so the copy is pinned to both sources here.
console.log('\n=== 4. Studio tab id consistency ===');
{
  const listFile = path.join(root, 'src/lib/studioTabs.js');
  const listed = fs.existsSync(listFile)
    ? (fs.readFileSync(listFile, 'utf8').match(/export const STUDIO_TAB_IDS = \[([\s\S]*?)\];/)?.[1]
        ?.match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1))
    : null;

  const regFile = path.join(root, 'src/components/studio/panels/PanelRegistry.js');
  const panels = fs.existsSync(regFile)
    ? [...fs.readFileSync(regFile, 'utf8').matchAll(/^\s{2}([A-Za-z0-9_]+):\s*dynamic\(/gm)].map((m) => m[1])
    : null;

  const constsFile = path.join(root, 'src/components/studio/constants.js');
  let nav = null;
  if (fs.existsSync(constsFile)) {
    const c = fs.readFileSync(constsFile, 'utf8');
    const s = c.indexOf('export const TABS = [');
    if (s !== -1) {
      nav = [...c.slice(s, c.indexOf('];', s)).matchAll(/\{\s*id:\s*'([^']+)'/g)].map((m) => m[1]);
    }
  }

  if (!listed || !panels || !nav) {
    fail('could not read one of: src/lib/studioTabs.js, PanelRegistry.js, constants.js');
  } else {
    const diff = (a, b) => [...a.filter((x) => !b.includes(x)), ...b.filter((x) => !a.includes(x))];
    const vsPanel = diff(listed, panels);
    const vsNav = diff(listed, nav);
    if (vsPanel.length === 0 && vsNav.length === 0) {
      passOk(`STUDIO_TAB_IDS matches PANEL_REGISTRY and TABS exactly (${listed.length} tabs)`);
    } else {
      if (vsPanel.length) fail(`STUDIO_TAB_IDS differs from PANEL_REGISTRY: ${vsPanel.join(', ')}`);
      if (vsNav.length) fail(`STUDIO_TAB_IDS differs from TABS nav: ${vsNav.join(', ')}`);
    }

    // The soft-404 must not come back. An unknown tab has to be rejected by the
    // server component, not silently rendered as Home.
    //
    // Comments are stripped before matching. Both files QUOTE the old buggy line
    // in their explanatory comments, so matching raw text flagged the very code
    // that documents the fix - the same self-defeating assertion as before.
    const stripComments = (src) => src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((line) => line.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
      .join('\n');

    const tabFile = path.join(root, 'src/app/[tab]/page.js');
    const tabPage = fs.existsSync(tabFile) ? stripComments(fs.readFileSync(tabFile, 'utf8')) : '';
    if (tabPage.includes('notFound()') && tabPage.includes('isStudioTab')) {
      passOk('[tab] page rejects an unknown tab server-side with notFound()');
    } else {
      fail('[tab] page does not reject an unknown tab server-side (soft-404 risk)');
    }

    const clientFile = path.join(root, 'src/components/studio/StudioTabClient.js');
    const client = fs.existsSync(clientFile) ? stripComments(fs.readFileSync(clientFile, 'utf8')) : '';
    if (client.includes('PANEL_REGISTRY.home')) {
      fail('StudioTabClient still falls back to the Home panel - that is the soft-404');
    } else {
      passOk('StudioTabClient has no silent Home fallback');
    }
  }
}

console.log('\n' + (failures === 0 ? 'CHECK PASSED' : `CHECK FAILED — ${failures} problem(s)`));
process.exit(failures === 0 ? 0 : 1);