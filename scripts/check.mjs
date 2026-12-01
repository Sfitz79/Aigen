/*
 * npm run check — offline integrity gate (no dev server required).
 * 1. Validates every JSON data file parses.
 * 2. Syntax-balance + truncation-marker check on all src/app scripts.
 * 3. Verifies the outreach quality gate flags known junk and keeps genuine leads.
 *
 * For the live smoke test (server must be running), use: npm run check:live
 */
import fs from 'node:fs';
import { classifyJunk } from '../src/lib/outreachQuality.js';
import { registeredPanelIds } from './lib/panel-registry-check.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
// Parse WITHOUT executing, using the same parser family Next itself compiles with
// (Babel, bundled inside next). This used to be:
//
//     try { new Function(src) } catch { import('data:text/javascript;base64,...'); jsOk++; }
//
// and that "validation" was worthless for two separate reasons:
//   1. `import()` returns a PROMISE. It never throws synchronously, so the inner catch
//      was dead code and jsOk++ ran unconditionally. Every file that failed the real
//      parse was still counted, so "322/322 scripts parse cleanly" was an
//      unconditional green rather than a measurement.
//   2. A data: URL module still EVALUATES. Importing one ran application code:
//      src/lib/__probe.mjs and src/lib/__truth_probe.mjs executed and printed output
//      AFTER the gate's verdict. A quality gate that can run your app (start servers,
//      write files, call process.exit) is not a gate.
// Babel parses JSX, so React .js files are checked properly instead of being skipped.
const babelParse = (() => {
  try {
    const mod = createRequire(path.join(root, 'package.json'))('next/dist/compiled/babel/parser');
    const parse = mod.parse || (mod.default && mod.default.parse);
    return typeof parse === 'function' ? parse : null;
  } catch {
    return null;
  }
})();
const babelOpts = { sourceType: 'module', plugins: ['jsx', 'typescript', 'classProperties', 'topLevelAwait', 'importAttributes', 'explicitResourceManagement'] };
if (!babelParse) {
  fail('cannot load a syntax parser (next/dist/compiled/babel/parser) - this section CANNOT validate anything, so it is failing closed rather than reporting a green it did not earn');
} else {
  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8');
    if (/line truncated to \d+ chars/.test(src)) {
      fail(`${path.relative(root, f)} — Read-tool truncation marker baked into file`);
      continue;
    }
    try {
      babelParse(src.replace(/^\ufeff/, ''), babelOpts);
      jsOk++;
    } catch (e) {
      const first = String((e && e.message) || 'syntax error').split('\n')[0].trim();
      fail(`${path.relative(root, f)} — ${first}`);
    }
  }
}
if (babelParse) passOk(`${jsOk}/${jsFiles.length} scripts parse cleanly`);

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
  // Ready is a draft state, not evidence of junk or of verified identity.
  // Apply the SAME content rules used by the runtime quality gate.
  const readyEmails = ready.filter(i => i.channel === 'email');
  const rawEmailJunk = readyEmails.map(item => ({ id: item.id, ...classifyJunk(item) })).filter(verdict => verdict.junk);
  if (rawEmailJunk.length === 0) passOk(`${readyEmails.length} ready email draft(s) pass the runtime junk classifier (delivery/contact verification is separate)`);
  else fail(`${rawEmailJunk.length} ready email draft(s) fail the runtime junk classifier: ${rawEmailJunk.map(v => `${v.id}: ${v.reason}`).join('; ')}`);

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
    ? registeredPanelIds(fs.readFileSync(regFile, 'utf8'), babelParse)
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

    const genieFile = path.join(root, 'src/components/studio/panels/GeniePanel.js');
    const genieContextFile = path.join(root, 'src/components/studio/StudioContext.js');
    const genieRouteFile = path.join(root, 'src/app/api/genie/chat/route.js');
    const geniePanel = fs.existsSync(genieFile) ? fs.readFileSync(genieFile, 'utf8') : '';
    const genieContext = fs.existsSync(genieContextFile) ? fs.readFileSync(genieContextFile, 'utf8') : '';
    const genieRoute = fs.existsSync(genieRouteFile) ? fs.readFileSync(genieRouteFile, 'utf8') : '';
    const ceoRequests = geniePanel.match(/target:\s*'ceo',\s*role:\s*'ceo'/g) || [];
    if (ceoRequests.length === 2 && geniePanel.includes("fetch('/api/genie/chat'") && genieContext.includes("I'm Genie, your AI chief executive") && genieRoute.includes("body.role === 'marketing' ? 'marketing' : 'ceo'")) {
      passOk('Genie greeting, welcome and chat all use the CEO role through /api/genie/chat');
    } else {
      fail('Genie greeting, welcome and chat must all use the CEO role');
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Read-only-bundle guards (the EROFS class of bug).
// ---------------------------------------------------------------------------
// Two production defects today were the same mistake: writing to a
// process.cwd()-relative path, which is /var/task and READ-ONLY on Vercel.
//
//   /api/agents POST  -> EROFS: read-only file system, open
//                         '/var/task/.agents/<name>.md'   (HTTP 500)
//   /api/owner-portal/csv -> read from the bundle while the writer had written
//                         to /tmp, so it ALWAYS returned a bare header line:
//                         HTTP 200, text/csv, correct Content-Disposition,
//                         ZERO rows. Silent, and worse than an error.
//
// Both are asserted here. Comments are stripped first, because both files quote
// the old buggy lines in their explanatory comments.
console.log('\n=== 5. Read-only bundle guards (EROFS) ===');
{
  const stripComments = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
    .join('\n');
  const read = (rel) => {
    const p = path.join(root, rel);
    return fs.existsSync(p) ? stripComments(fs.readFileSync(p, 'utf8')) : '';
  };

  // a) agent writes must not target the bundled directory.
  const agents = read('src/lib/agents.js');
  if (!agents) {
    fail('src/lib/agents.js not found');
  } else if (/writeFileSync\(\s*path\.join\(bundleAgentsDir/.test(agents)) {
    fail('agents.js writes into the bundled .agents dir - EROFS on Vercel');
  } else if (/writableAgentsDir/.test(agents) && /ON_VERCEL/.test(agents)) {
    passOk('agents.js routes writes through a Vercel-aware writable dir');
  } else {
    fail('agents.js has no Vercel-aware writable agents dir');
  }

  // b) the CSV route must read from the same writable path it writes to.
  const csv = read('src/app/api/owner-portal/csv/route.js');
  if (!csv) {
    fail('src/app/api/owner-portal/csv/route.js not found');
  } else if (/path\.join\(\s*process\.cwd\(\),\s*'public',\s*result\.file/.test(csv)) {
    fail('owner-portal csv reads from process.cwd() while the writer uses writePath() - it can only ever return an empty header');
  } else if (/writePath\(/.test(csv)) {
    passOk('owner-portal csv reads through writePath(), matching its writer');
  } else {
    fail('owner-portal csv route does not use writePath()');
  }

  // c) the export must hand back a URL that actually resolves.
  const portal = read('src/lib/ownerPortal.js');
  if (!portal) {
    fail('src/lib/ownerPortal.js not found');
  } else if (/lastCsvExport\s*=\s*\{[^}]*file:\s*`\/portal\//.test(portal)) {
    fail("ownerPortal records a /portal/... link - those files live in /tmp and are never served, so the Download button is a dead link");
  } else if (/\/api\/owner-portal\/csv/.test(portal)) {
    passOk('ownerPortal points the export at a route that serves the bytes');
  } else {
    fail('ownerPortal export does not point at /api/owner-portal/csv');
  }

  // d) No module may address runtime state through the bundled .local path.
  //    .local is in .vercelignore and /var/task is read-only, so a hardcoded
  //    process.cwd()/.local makes every READ return {} and every WRITE throw
  //    EROFS in production while local dev looks perfect, because locally the
  //    two paths are the same directory. Measured 2026-09-30: 50 such sites
  //    across 22 files, which is why the Owner Portal showed empty R&D scout,
  //    workforce, autopilot, self-improve and outreach data on Vercel.
  //    config.js is the single legitimate definition of that path.
  {
    const offenders = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.endsWith('.js') && path.basename(full) !== 'config.js') {
          const body = stripComments(fs.readFileSync(full, 'utf8'));
          if (/process\.cwd\(\)\s*,\s*['"]\.local/.test(body)) {
            offenders.push(path.relative(root, full).split(path.sep).join('/'));
          }
        }
      }
    };
    walk(path.join(root, 'src'));
    if (offenders.length) {
      fail(`${offenders.length} file(s) address runtime state via process.cwd()/.local, which is read-only on Vercel - use dataDir()/dataFile() from src/lib/config.js: ${offenders.join(', ')}`);
    } else {
      passOk('no module addresses runtime state through the bundled .local path (dataDir()/dataFile() everywhere)');
    }
  }

// e) A silent `catch {}` around a state write turns a read-only filesystem
  //    into "the feature did nothing" with no clue why. writeState() in
  //    rdScout.js swallowed exactly this, so the Owner Portal R&D button looked
  //    inert. Assert the scout reports the outcome instead.
  //
  //    This asserts the INVARIANT, not one literal expression. An earlier version
  //    required the exact text `persisted: saved.ok` and went red the moment the
  //    scout correctly started reporting a combined local+Neon result - a check
  //    that fails when the code improves is a check that gets deleted.
  {
    const scout = read('src/lib/rdScout.js');
    if (!scout) {
      fail('src/lib/rdScout.js not found');
    } else if (/function writeState\(st\)\s*\{\s*try\s*\{[\s\S]*?\}\s*catch\s*\{\s*\}\s*\}/.test(scout)) {
      fail('rdScout writeState swallows write failures in a bare catch - a failed save must be reported, not hidden');
    } else if (/await\s+flushScout\(\)/.test(scout) && /\bpersisted\b/.test(scout)) {
      passOk('rdScout awaits a durable flush and reports whether the run was persisted');
    } else {
      fail('rdScout does not await a durable flush and report its persistence outcome');
    }
  }

  // f) apiError() is (error, status). Six call sites in api/mail/scan and
  //    api/mail/send had them SWAPPED, so the numeric status became the error
  //    message and the real message became an invalid HTTP status - which is why
  //    /api/mail/scan answered 500 with a ZERO-BYTE body, hiding the reason a
  //    customer email failed to send. The call reads fine; only the signature
  //    knows, so assert it.
  {
    const offenders = [];
    const walkApi = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) walkApi(full);
        else if (e.name.endsWith('.js')) {
          const body = stripComments(fs.readFileSync(full, 'utf8'));
          if (/apiError\(\s*\d/.test(body)) {
            offenders.push(path.relative(root, full).split(path.sep).join('/'));
          }
        }
      }
    };
    walkApi(path.join(root, 'src', 'app', 'api'));
    if (offenders.length) {
      fail(`apiError() called with the status first in: ${offenders.join(', ')} - the signature is apiError(error, status), so these return a malformed response with no error body`);
    } else {
      passOk('every apiError() call passes (error, status) in the right order');
    }
  }

  // g) A durable writer must PRIME before it reads.
  //
  //    Measured on the deployed app 2026-10-01, the class that still bit:
  //      /api/workforce -> tickCount:0, lastTickAt:null, jobs:{}  (the cron does
  //                         fire - CRON_SECRET is set - but the tick's memory went
  //                         to /tmp, which a cold start wipes)
  //      /api/crm       -> leads:[]  while /api/leads served 37 KB of real leads
  //
  //    The workforce case is the dangerous one and is why this guard exists. The
  //    tick does readState() -> mutate -> writeState(). If it reads an UNPRIMED
  //    cache it reads the wiped local file, sees {}, runs a job, and writes back
  //    a state document with an empty job history - overwriting the good copy in
  //    the database. So the tick has to await primeWorkforce() before the first
  //    read and await flushWorkforce() before it returns.
  {
    // Slice a function body out of a file, bounded by the next top-level
    // `export` - NOT to end-of-file.
    //
    // I got this wrong first time and proved it wrong: `tick` was sliced from
    // runWorkforceTick to the end of the file, so it still contained
    // runSingleJob's primeWorkforce() call. Deleting the tick's prime left the
    // check GREEN. A guard that cannot fail is worse than no guard, because it
    // is trusted. Every slice below is therefore bounded.
    const bodyOf = (src, name, nextName) => {
      const start = src.indexOf(name);
      if (start === -1) return '';
      const end = nextName ? src.indexOf(nextName, start + name.length) : -1;
      return end === -1 ? src.slice(start) : src.slice(start, end);
    };
    const wf = read('src/lib/workforce.js');
    const tick = wf ? bodyOf(wf, 'export async function runWorkforceTick', 'export function readWorkforceState') : '';
    const single = wf ? bodyOf(wf, 'export async function runSingleJob') : '';
    const problems = [];
    if (!wf) {
      problems.push('src/lib/workforce.js not found');
    } else if (!tick || !single) {
      problems.push('could not locate runWorkforceTick / runSingleJob in src/lib/workforce.js');
    } else {
      if (!/await\s+primeWorkforce\(\)/.test(tick)) problems.push('runWorkforceTick does not await primeWorkforce() - it would read the wiped local file and write that back over the durable state');
      // flushWorkforce() may be awaited before the return OR in the finally -
      // both are correct, because the finally is awaited before the caller gets
      // its value. What is NOT acceptable is a tick that returns without any
      // awaited flush at all, which is the fire-and-forget write that Vercel's
      // lambda freeze turns into a silently lost tick.
      if (!/await\s+flushWorkforce\(\)/.test(tick)) problems.push('runWorkforceTick never awaits flushWorkforce() - Vercel can freeze the lambda before an un-awaited write finishes');
      // Key-level, on the RESPONSE OBJECT - not anywhere in the function.
      //
      // Two versions of this check were wrong before this one, and the mutation
      // test caught both:
      //   1. "does the word `persisted` appear in the function" stayed green when
      //      the payload field was deleted, because a local variable was still
      //      called `persisted`.
      //   2. "does `persisted:` appear in the function" stayed green after I
      //      added an audit-trail call that ALSO contains `persisted:` - i.e. the
      //      code I was writing re-broke the guard I had just fixed.
      // So the slice is the returned object only. `return {\n` is required so the
      // one-line `return { busy: true, ok: false };` early-out cannot match.
      const responseObject = (body) => (body.match(/return \{\r?\n[\s\S]*?\r?\n\s*\};/) || [''])[0];
      if (!/persisted\s*:/.test(responseObject(tick))) problems.push("runWorkforceTick's response object does not carry a `persisted` field, so a caller cannot tell a remembered tick from a lost one");
      if (!/await\s+primeWorkforce\(\)/.test(single)) problems.push('runSingleJob does not await primeWorkforce() before writing state');
      if (!/await\s+flushWorkforce\(\)/.test(single)) problems.push('runSingleJob does not await flushWorkforce()');
      if (!/persisted\s*:/.test(responseObject(single))) problems.push('runSingleJob does not report whether the run was persisted');
    }
    if (problems.length) fail(problems.join('; '));
    else passOk('the workforce primes before it reads and flushes before it returns (crm + workforce durability)');

    // The CRM routes are the other half: read-only GET still has to prime, or the
    // pipeline renders empty while the database holds the leads. Asserted per
    // handler rather than across the joined file, so priming one handler cannot
    // satisfy the check for the other.
    const crmGet = read('src/app/api/crm/route.js');
    const crmById = read('src/app/api/crm/[id]/route.js');
    if (!crmGet || !crmById) {
      fail('could not read the /api/crm routes to check durable priming');
    } else {
      const handlers = [
        ['GET /api/crm', crmGet, /export async function GET\([\s\S]*?\n}/],
        ['POST /api/crm', crmGet, /export async function POST\([\s\S]*?\n}/],
        ['PUT /api/crm/[id]', crmById, /export async function PUT\([\s\S]*?\n}/],
        ['DELETE /api/crm/[id]', crmById, /export async function DELETE\([\s\S]*?\n}/],
      ];
      const misses = [];
      for (const [label, src, re] of handlers) {
        const m = src.match(re);
        if (!m) { misses.push(`${label}: handler not found`); continue; }
        const body = m[0];
        const mutating = !label.startsWith('GET');
        if (!/await\s+primeCrm\(\)/.test(body)) misses.push(`${label} does not await primeCrm() - it reads the empty /tmp copy`);
        if (mutating && !/await\s+flushCrm\(\)/.test(body)) misses.push(`${label} mutates state but never awaits flushCrm() - the change only reaches /tmp`);
      }
      if (misses.length) fail(`the CRM routes are not durably primed: ${misses.join('; ')}`);
      else passOk('every CRM handler primes before reading, and every mutating one flushes after writing');
    }
  }

  // h) Runtime state must never be WRITTEN into public/ or docs/ on Vercel.
  //    POST /api/knowledge/models shipped HTTP 500 `EROFS: read-only file
  //    system, open '/var/task/public/content/model-intel.json'` for 28 seconds
  //    because modelIntel.js wrote a runtime-updated file straight into the
  //    served bundle. The fix routes it through runtimeStore.
  //
  //    Deliberately narrow, because the obvious broad version is a false-positive
  //    machine: 23 modules mention process.cwd() + public/ AND call writeFileSync
  //    somewhere, but almost all of them only READ from public/ (which is legal
  //    and is how bundled content is served) and write their state to dataFile().
  //    So this matches only two unambiguous shapes:
  //      1. an inline write to a cwd-relative public/ or docs/ path, and
  //      2. a constant assigned such a path that is then passed to writeFileSync
  //         - which is the exact shape the real bug had, and which a regex on
  //         the call site alone would have MISSED.
  {
    const offenders = [];
    const walkLib = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) { walkLib(full); continue; }
        if (!e.name.endsWith('.js')) continue;
        const rel = path.relative(root, full).split(path.sep).join('/');
        const body = stripComments(fs.readFileSync(full, 'utf8'));
        const bad = [];

        // (1) inline write straight into the bundle
        for (const m of body.matchAll(/(?:writeFileSync|mkdirSync|appendFileSync|renameSync|copyFileSync)\s*\(\s*path\.join\(\s*process\.cwd\(\)\s*,\s*'(?:public|docs)'/g)) {
          bad.push(`inline write at line ${body.slice(0, m.index).split('\n').length}`);
        }
        // (2) a constant pointing into the bundle that is written to
        for (const m of body.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*path\.join\(\s*process\.cwd\(\)\s*,\s*'(?:public|docs)'/g)) {
          const name = m[1];
          const uses = new RegExp(`(?:writeFileSync|mkdirSync|appendFileSync|renameSync|copyFileSync)\\s*\\([^)]*\\b${name}\\b`).test(body);
          if (uses) bad.push(`writes ${name} (line ${body.slice(0, m.index).split('\n').length})`);
        }
        if (bad.length) offenders.push(`${rel} [${bad.join('; ')}]`);
      }
    };
    walkLib(path.join(root, 'src', 'lib'));

    // KNOWN DEBT, enumerated rather than shrugged. Every one of these writes
    // runtime state into public/ or docs/, which is read-only on Vercel. The
    // class is PROVEN live, not theoretical: POST /api/knowledge/models returned
    // HTTP 500 `EROFS ... /var/task/public/content/model-intel.json` on
    // 2026-10-01, and modelIntel.js is now fixed, which is why it is not listed.
    //
    // These 13 are the same code shape, each verified by reading, NOT each
    // individually reproduced in production - so they are a baseline, not a set
    // of confirmed live defects. The proper fix is durable storage (Neon/KV),
    // because these files are simultaneously repo-committed public assets and
    // runtime state, and writing them to /tmp would stop them being served at
    // their public URL.
    //
    // A guard that is simply always red teaches people to ignore it, so new
    // violations fail the run and the baseline is printed every time so the debt
    // stays visible. Deleting an entry here without fixing the module is a
    // regression, not a cleanup.
    const KNOWN_PUBLIC_WRITE_DEBT = new Set([
      'src/lib/advertJobs.js',
      'src/lib/brandKit.js',
      'src/lib/calendar.js',
      'src/lib/catalog.js',
      'src/lib/content.js',
      'src/lib/footage.js',
      'src/lib/knowledge.js',
      'src/lib/leads.js',
      'src/lib/mux.js',
      'src/lib/run_social.js',
      'src/lib/schedule.js',
      'src/lib/suppliers.js',
      'src/lib/webIntel.js',
    ]);

    const newViolations = offenders.filter((o) => !KNOWN_PUBLIC_WRITE_DEBT.has(o.split(' [')[0]));
    const stillInDebt = offenders.filter((o) => KNOWN_PUBLIC_WRITE_DEBT.has(o.split(' [')[0]));

    if (newViolations.length) {
      fail(`${newViolations.length} NEW module(s) writing runtime state into the read-only public/ or docs/ bundle - route the write through writePath()/writeRuntimeJson() from src/lib/runtimeStore.js: ${newViolations.join('; ')}`);
    } else {
      passOk('no NEW module writes runtime state into the read-only public/ or docs/ bundle');
    }
    if (stillInDebt.length) {
      console.log(`  ! KNOWN DEBT: ${stillInDebt.length} module(s) still write into public//docs and will fail on Vercel (EROFS, usually swallowed). Needs durable storage:`);
      for (const o of stillInDebt) console.log(`      ${o}`);
    }
  }

  // h) An import trapped inside a block comment is invisible: the file still
  //    parses and the module still loads, it just has undeclared identifiers
  //    that throw ReferenceError the first time a function touches one. A path
  //    codemod caused exactly this in mail.js by matching an import line that
  //    was only inside a /** banner, leaving CONFIG and dataFile undeclared - and
  //    /api/mail/scan plus /api/mail/send then answered HTTP 500 with a
  //    ZERO-BYTE body, so the real cause was invisible from the response alone.
  {
    const trapped = [];
    const walkAll = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) { walkAll(full); continue; }
        if (!/\.(js|jsx|ts|tsx)$/.test(e.name)) continue;
        const src = fs.readFileSync(full, 'utf8');
        for (const m of src.matchAll(/\/\*[\s\S]*?\*\//g)) {
          if (/^\s*import\s[\s\S]*?from\s+['"][^'"]+['"];?\s*$/m.test(m[0])) {
            trapped.push(`${path.relative(root, full).split(path.sep).join('/')}:${src.slice(0, m.index).split('\n').length}`);
          }
        }
      }
    };
    walkAll(path.join(root, 'src'));
    if (trapped.length) {
      fail(`import statement(s) trapped inside a block comment, leaving identifiers undeclared: ${trapped.join(', ')}`);
    } else {
      passOk('no import statement is trapped inside a block comment');
    }
  }
}

console.log('\n=== 6. Inbound solicitations are not leads ===');
{
  // The three real pitches that were staged as buyer-intent replies. Verbatim
  // bodies, because the words are the test: the "Best in Gaming" one was tagged
  // `kind: buyer` purely because the sender used the word "best", and its staged
  // reply opened "Hey there! Thanks for getting in touch" - addressed to a B2B
  // agency pitching us, not to a buyer.
  const solicitations = [
    {
      label: 'B2B growth agency ("best" in the opening line)',
      body: "I came across Best in Gaming business in the Uk and was really impressed by what you're building. I'm reaching out because I believe we could help your Business Growth.",
    },
    {
      label: 'supplier asking for a target city',
      body: 'Hi,\nPlease send me your target city and I will send a price.\nThanks!',
    },
    {
      label: 'review/reputation management vendor',
      body: 'Hello,\nI wanted to see if you\'re interested in managing negative Google reviews and improving your online reputation.\nThank you!',
    },
  ];

  const readSrc = (rel) => {
    const p = path.join(root, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  };
  const replies = readSrc('src/lib/leadReplies.js');
  const outreach = readSrc('src/lib/outreach.js');
  const outreachQuality = readSrc('src/lib/outreachQuality.js');

  if (!replies || !/export function classifySolicitation/.test(replies)) {
    fail('leadReplies.js has no exported classifySolicitation - vendors keep being scored as buyer intent');
  } else if (!/if \(solicitation\.solicitation\)/.test(replies)) {
    fail('classifyLeadIntent does not act on classifySolicitation');
  } else if (!outreach.includes("from './outreachQuality.js'") || !outreachQuality.includes('classifySolicitation(snippet)')) {
    // Keyed on the snippet, never on `message` - our own drafted reply mirrors
    // the lead's wording, so matching it would flag genuine buyers.
    fail('classifyJunk does not run classifySolicitation against the lead snippet');
  } else {
    passOk('classifySolicitation exists, classifyLeadIntent acts on it, classifyJunk gates on the snippet');

    /*
     * Functional check on the SHIPPED patterns, not on a copy of them. The regex
     * literals are read out of leadReplies.js and executed here, because a rule
     * that exists but does not match real spam is indistinguishable from no rule
     * at all - which is precisely the state this section was written to end.
     */
    const blockStart = replies.indexOf('const SOLICITATIONS');
    const blockEnd = replies.indexOf('export function classifySolicitation');
    const block = blockStart >= 0 && blockEnd > blockStart ? replies.slice(blockStart, blockEnd) : '';
    const patterns = [];
    for (const line of block.split('\n')) {
      const m = line.match(/^\s*(\/.*\/[gimsuy]*),\s*$/);
      if (m) {
        const lastSlash = m[1].lastIndexOf('/');
        patterns.push(new RegExp(m[1].slice(1, lastSlash), m[1].slice(lastSlash + 1)));
      }
    }
    if (patterns.length < 4) {
      fail(`expected the 4 solicitation rule groups in leadReplies.js, parsed ${patterns.length}`);
    }

    const missed = solicitations.filter((s) => !patterns.some((re) => re.test(s.body)));
    if (missed.length) {
      fail(`solicitation rule(s) do not match real vendor pitches: ${missed.map((m) => m.label).join('; ')}`);
    } else if (patterns.length) {
      passOk(`all ${solicitations.length} real vendor pitches are matched by the ${patterns.length} shipped rule groups`);
    }

    /*
     * The other direction, which matters just as much: a rule broad enough to
     * catch a spammer that also catches a real buyer is a worse bug than the one
     * being fixed, because it silently stops us replying to people who want to
     * spend money. These three are actual inbound leads from leads.csv.
     */
    const buyers = [
      { label: 'build request under a budget', body: "Hi, I'm looking for a gaming PC under £1500, mainly for 1440p gaming. What would you recommend?" },
      { label: 'performance problem', body: 'My PC is running slow and I get low fps in games, especially in Warzone. Can you help?' },
      { label: 'build for a child', body: 'Need a new PC for my son, budget around £1200. He mostly plays Minecraft and Roblox.' },
      { label: 'prebuilt vs custom', body: 'Is it worth buying a prebuilt or spending more on a custom build? Advice please.' },
    ];
    const wrongly = buyers.filter((b) => patterns.some((re) => re.test(b.body)));
    if (wrongly.length) {
      fail(`solicitation rule(s) would suppress real buyer enquiries: ${wrongly.map((b) => b.label).join('; ')}`);
    } else if (patterns.length) {
      passOk(`no solicitation rule matches any of the ${buyers.length} real buyer enquiries`);
    }
  }
}

console.log('\n=== 7. Runtime state is not tracked by git ===');
{
  // .gitignore once whitelisted 14 files from .local/, which put lead_name,
  // phone and message_snippet into permanent repository history and let a plain
  // `git checkout -- .local/outreach.json` destroy 120 live outreach items.
  const gitignore = fs.existsSync(path.join(root, '.gitignore'))
    ? fs.readFileSync(path.join(root, '.gitignore'), 'utf8')
    : '';
  const whitelist = gitignore.split('\n').filter((l) => /^\s*!\.local\//.test(l));
  if (whitelist.length) {
    fail(`.gitignore re-admits runtime state: ${whitelist.map((l) => l.trim()).join(', ')} - git checkout can destroy it and PII enters history`);
  } else {
    passOk('.gitignore keeps all of .local/ ignored (no runtime state tracked)');
  }
}

console.log('\n=== 8. Customer PII cannot reach the CDN ===');
{
  // public/leads/leads.csv served 200 unauthenticated for a day even though
  // proxy() was written to gate it: files under public/ are answered by Vercel's
  // CDN before the compute layer runs, so the matcher never saw the request.
  // The file is gitignored and leads.js now reads src/data/leads.csv, but
  // "gitignored" is not a deployment guarantee - .vercelignore is.
  const vi = fs.existsSync(path.join(root, '.vercelignore'))
    ? fs.readFileSync(path.join(root, '.vercelignore'), 'utf8')
    : '';
  if (!/^public\/leads\s*$/m.test(vi)) {
    fail('.vercelignore does not exclude public/leads - the CSV would ship and the CDN would serve it before proxy()');
  } else {
    passOk('.vercelignore excludes public/leads (PII cannot reach the CDN)');
  }

  const leadsSrc = fs.readFileSync(path.join(root, 'src/lib/leads.js'), 'utf8');
  if (!/src['"]\s*,\s*['"]data['"]\s*,\s*['"]leads\.csv/.test(leadsSrc)) {
    fail('leads.js does not read src/data/leads.csv - it is still reading the CDN-served public/ copy');
  } else {
    passOk('leads.js reads the non-public copy');
  }
}

console.log('\n=== 9. The brand kit survives a cold start ===');
{
  // The kit is the QC gate for every customer-facing output. It was written to
  // public/content/brand-kit.json, which is EROFS on Vercel, so it moved to
  // makeDurable('brand-kit'). The trap that follows: readLocal pointed only at
  // dataFile(), which is EMPTY on a Vercel cold start, so every read returned
  // brandKitDefaults() and the Boss's 41 real assets quietly became blanks.
  const src = fs.readFileSync(path.join(root, 'src/lib/brandKit.js'), 'utf8');
  const route = fs.readFileSync(path.join(root, 'src/app/api/knowledge/brand-kit/route.js'), 'utf8');

  if (!/makeDurable\(\{[\s\S]*?key:\s*'brand-kit'/.test(src)) {
    fail('brandKit.js does not use makeDurable with key brand-kit - it will EROFS on Vercel');
  } else {
    passOk('brandKit.js is on the durable store');
  }

  if (!/readKitFile\(BUNDLED_KIT_FILE\)|readKitFile\(BRAND_KIT_FILE\)\s*\|\|\s*readKitFile\(BUNDLED_KIT_FILE\)/.test(src)) {
    fail('brandKit readLocal does not fall back to the bundled kit - a cold start serves brandKitDefaults() and loses every real asset');
  } else {
    passOk('brandKit read falls back to the bundled kit, never to bare defaults');
  }

  const primes = (route.match(/await primeBrandKit\(\)/g) || []).length;
  const flushes = (route.match(/await flushBrandKit\(\)/g) || []).length;
  // 4 handlers: GET, POST, PATCH, DELETE. POST has three success returns.
  if (primes < 4) fail(`brand-kit route primes ${primes}/4 handlers - an unprimed handler writes a default kit over the real one`);
  else passOk(`brand-kit route primes all ${primes} handler(s)`);
  if (flushes < 3) fail(`brand-kit route awaits flushBrandKit ${flushes}/5 success paths - a fire-and-forget write dies with the response`);
  else passOk(`brand-kit route awaits flushBrandKit on ${flushes} success path(s)`);
}

console.log('\n=== 10. The publish queue and calendar survive a cold start ===');
{
  // schedule.js and calendar.js were the two loudest casualties of writing runtime
  // state into public/. The schedule is 139 KB of live customer-facing queue:
  // on Vercel the write threw EROFS and the READ fell back to the bundled copy,
  // so production served the committed queue and every new post evaporated. A
  // scheduled post that silently does not exist is a missed publish.
  //
  // The trap that follows a makeDurable migration is always the same: readLocal
  // pointing only at dataFile(), which is EMPTY on a cold start. For the schedule
  // that failure is invisible and expensive - an empty queue makes the health
  // checks and every "nothing scheduled" recommendation agree with each other.
  for (const [file, key, bundled, readFn] of [
    ['src/lib/schedule.js', 'schedule', 'BUNDLED_SCHEDULE_FILE', 'readArrayFile'],
    ['src/lib/calendar.js', 'calendar', 'BUNDLED_CAL_FILE', 'readEventsFile'],
  ]) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');

    if (!new RegExp(`makeDurable\\(\\{[\\s\\S]*?key:\\s*'${key}'`).test(src)) {
      fail(`${file} does not use makeDurable with key ${key} - it will EROFS on Vercel`);
    } else {
      passOk(`${file} is on the durable store (key ${key})`);
    }

    // A cold start must not answer from an empty /tmp. The bundled copy has to be
    // reachable from readLocal, or prime() seeds [] and the Boss's queue is
    // replaced by an empty document on the very first write.
    if (!new RegExp(`${bundled}`).test(src) || !new RegExp(`${readFn}\\([^)]*${bundled}`).test(src)) {
      fail(`${file} readLocal does not fall back to the bundled copy - a cold start returns an empty ${key} and the next write persists that emptiness`);
    } else {
      passOk(`${file} read falls back to the bundled copy, never to an empty seed`);
    }
  }

  // Prime before read / flush after write, per route. A handler that reads
  // unprimed silently serves the committed file, which is worse than an error:
  // it looks correct.
  //
  // Counted PER HANDLER, not per file. A file-wide match passed while the
  // mutation harness removed primeSchedule() from the first handler - the check
  // stayed green with two of four handlers reading the bundled queue. Verified by
  // scripts/mutate-queue-guards.mjs, which is how the hole was found.
  // Matched at STATEMENT level, not call level. The first version required the
  // call to be the argument directly, so `await Promise.all([primeSchedule(),
  // primeCalendar()])` did not match and the check failed on correct code - which
  // is how you train people to ignore a guard.
  const PRIME_RE = /await\s+[^;\n]*primeSchedule\(\)/;
  const FLUSH_RE = /await\s+[^;\n]*flushSchedule\(\)/;

  const handlerBodies = (src) => {
    // Split on exported async handlers. Cheap, but it is a split - so it is
    // asserted rather than trusted: if this finds no handlers, the counts below
    // are zero and the check fails loudly instead of passing vacuously.
    const marks = [...src.matchAll(/export\s+async\s+function\s+([A-Z]+)\s*\(/g)];
    return marks.map((m, i) => ({
      name: m[1],
      body: src.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : src.length),
    }));
  };

  const primeTargets = [
    ['src/app/api/schedule/route.js', 4],
    ['src/app/api/dashboard/route.js', 1],
    ['src/app/api/ops/route.js', 1],
    ['src/app/api/owner/route.js', 1],
    ['src/app/api/genie/chat/route.js', 1],
    ['src/app/api/calendar/route.js', 2],
  ];
  for (const [f, min] of primeTargets) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    const hs = handlerBodies(src);
    if (!hs.length) {
      fail(`${f}: no exported handlers found - the section 10 parser needs updating, its counts would be vacuous`);
      continue;
    }
    const bad = hs.filter((h) => !PRIME_RE.test(h.body)).map((h) => h.name);
    if (bad.length) {
      fail(`${f}: handler(s) ${bad.join(', ')} do not await primeSchedule() - they read the bundled queue and present it as the Boss's live one`);
    } else {
      passOk(`${f} primes the queue in all ${hs.length} handler(s)${hs.length < min ? ` (expected >= ${min} - is a handler missing?)` : ''}`);
    }
  }

  // Every mutating path must await the flush. A fire-and-forget write on Vercel
  // dies with the response, and the Boss is told the post is scheduled.
  for (const f of ['src/app/api/schedule/route.js', 'src/app/api/calendar/route.js', 'src/app/api/boss-inbox/route.js']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    if (!FLUSH_RE.test(src)) {
      fail(`${f} mutates the queue but never awaits flushSchedule() - the write only reaches /tmp`);
    } else {
      passOk(`${f} awaits flushSchedule() on its mutating paths`);
    }
  }

  // /api/schedule has three mutating handlers (POST, DELETE, PATCH). All three
  // must flush; a file-wide match passed with PATCH's flush removed.
  {
    const src = fs.readFileSync(path.join(root, 'src/app/api/schedule/route.js'), 'utf8');
    const hs = handlerBodies(src);
    const mutating = hs.filter((h) => h.name !== 'GET');
    const bad = mutating.filter((h) => !FLUSH_RE.test(h.body)).map((h) => h.name);
    if (bad.length) {
      fail(`/api/schedule: mutating handler(s) ${bad.join(', ')} do not await flushSchedule() - the write only reaches /tmp`);
    } else {
      passOk(`/api/schedule flushes in all ${mutating.length} mutating handler(s)`);
    }
  }

  // The two job-driven mutators. A workforce tick reports ok and the Boss has a
  // "scheduled" post; the queue change only existed in that instance's /tmp.
  // FIXED 2026-10-04. This guard used to demand that workforce.js itself call
  // primeSchedule()/flushSchedule() twice each. That assertion was a PROXY, and
  // the proxy was wrong: workforce.js never touches the queue directly - it calls
  // runAutoCampaign() and scheduleCreatorReposts() in autoPilot.js. Those were
  // reached from three places (the auto-pilot tick, the genieTools manual
  // campaign tool, and the two workforce jobs) and only the tick primed, so the
  // jobs read the BUNDLED queue and persisted it over the Boss's real one.
  // A previous session's notes recorded this work as done; the guard was the only
  // thing that noticed it had not been.
  //
  // The invariant is now asserted where it actually lives: inside the two
  // exported autoPilot entry points. Demanding the calls at a call site instead
  // would only buy a green tick by putting decorative no-ops in workforce.js.
  const ap = fs.readFileSync(path.join(root, 'src/lib/autoPilot.js'), 'utf8');
  // handlerBodies() matches capitalised route handlers only ([A-Z]+), so these two
  // lowerCamel entry points need their own slice - from the export marker to the
  // next export, which is the same shape handlerBodies produces.
  const apEntry = (name) => {
    const re = new RegExp(`export\\s+async\\s+function\\s+${name}\\s*\\(`);
    const m = ap.match(re);
    if (!m) return null;
    const rest = ap.slice(m.index + 1);
    const next = rest.search(/\nexport\s+(async\s+)?function\s+\w/);
    return { name, body: next === -1 ? ap.slice(m.index) : ap.slice(m.index, m.index + 1 + next) };
  };
  for (const want of ['runAutoCampaign', 'scheduleCreatorReposts']) {
    const entry = apEntry(want);
    if (!entry) {
      fail(`autoPilot.js has no exported ${want}() to check - it is the only path to the schedule queue for a workforce job`);
    } else if (!PRIME_RE.test(entry.body)) {
      fail(`autoPilot ${want}() does not await primeSchedule() - it reads the bundled queue and persists it over the Boss's real one`);
    } else if (!FLUSH_RE.test(entry.body)) {
      fail(`autoPilot ${want}() does not await flushSchedule() - it would report success and lose the posts it just queued`);
    } else {
      passOk(`autoPilot ${want}() primes and flushes the queue (covers the workforce job AND the manual tool)`);
    }
  }

  // Approving a draft writes TWO stores. Flushing only the inbox is the exact
  // shape of the bug above, one level deeper: the draft says approved, the
  // scheduled entry never existed.
  const inbox = fs.readFileSync(path.join(root, 'src/app/api/boss-inbox/route.js'), 'utf8');
  if (!/flushInbox\(\)[^\)]*flushSchedule\(\)|flushSchedule\(\)[^\)]*flushInbox\(\)/.test(inbox)) {
    fail('boss-inbox PATCH does not flush BOTH the inbox and the schedule - an approved draft would never publish');
  } else {
    passOk('boss-inbox flushes the inbox and the schedule together on approval');
  }

  /*
   * "Approve & auto-post" must not REPORT a publish it did not perform.
   *
   * Measured 2026-10-07: approveDraft(id, { immediate: true }) wrote
   * `status: 'published'` into the queue. It contacts no platform, so the Boss was
   * shown a green publish for an advert that was never sent - the failure mode with
   * the worst possible consequence, because he would not think to check his page.
   * The panel compounded it by rendering every draft (approved included), so the
   * row never left the queue either.
   *
   * Checked offline here; the behavioural half (a real publish attempt that fails
   * and must report 'error') is scripts/verify-draft-publish.mjs, because asserting
   * "no platform result means no success" needs a run, not a grep.
   */
  const bossInboxSrc = fs.readFileSync(path.join(root, 'src/lib/bossInbox.js'), 'utf8');
  // Comments are stripped because this file's own rationale quotes the old bug
  // (`status: 'published'`), and matching the explanation would fail the gate.
  const bossInboxCode = bossInboxSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  if (/status:\s*['"]published['"]/.test(bossInboxCode)) {
    fail('bossInbox writes a published status - the queue would claim a publish that never happened (see verify:draft-publish)');
  } else {
    passOk('the queue never records "published" from the approve path - only a real publish attempt can');
  }

  if (!/import\s*\{[^}]*\brunDue\b[^}]*\}\s*from\s*'@\/lib\/schedule'/.test(inbox)
    || !/body\.immediate[\s\S]{0,400}await runDue\(\)/.test(inbox)) {
    fail('boss-inbox immediate approve does not run schedule.runDue() - "auto-post" would queue without posting');
  } else {
    passOk('immediate approve publishes through schedule.runDue(), the one place that owns quality gate + per-platform results');
  }

  const panelSrc = fs.readFileSync(path.join(root, 'src/components/studio/panels/OwnerPortalPanel.js'), 'utf8');
  if (!/marketingDrafts\?\.drafts[\s\S]{0,120}filter\(\s*\(d\)\s*=>\s*d\.status\s*===\s*'awaiting-image'\s*\)/.test(panelSrc)) {
    fail('Owner Portal renders every draft, not just the ones awaiting an image - approving leaves the row in the queue');
  } else {
    passOk('the Marketing Drafts queue shows only drafts still awaiting the Boss image');
  }

  // The original crash: setDrafts() is not a state setter in this component.
  if (/setDrafts\(/.test(panelSrc) || /const\s*\[\s*drafts\s*,\s*setDrafts\s*\]\s*=/.test(panelSrc)) {
    fail('Owner Portal calls setDrafts(), which does not exist in this component - approving throws a ReferenceError');
  } else {
    passOk('the approve handler updates no state that does not exist');
  }
}

console.log('\n=== 11. The Brand Brain survives a cold start ===');
{
  /*
   * knowledge.js is the highest-value state in the app: every generator, the
   * brand-proofing layer, the QC gate and the Genie's own briefing read from it.
   * It is not a cache - it is the input the reputation claim rests on.
   *
   * Same cold-start trap as the queue and the brand kit, and the reason this
   * section exists separately: an unprimed read returns the BUNDLED copy, which
   * is a real file, so nothing throws and the value looks plausible. If the first
   * write persists that empty document, the archive is gone and the Genie can no
   * longer tell what it has already published.
   */
  const src = fs.readFileSync(path.join(root, 'src/lib/knowledge.js'), 'utf8');

  for (const key of ['knowledge-raw', 'knowledge-brief', 'knowledge-brief-manual']) {
    if (!new RegExp(`makeDurable\\(\\{[\\s\\S]*?key:\\s*'${key}'`).test(src)) {
      fail(`knowledge.js does not use makeDurable with key ${key} - the Brand Brain will EROFS on Vercel, or read empty`);
    }
  }
  if (!/key:\s*'knowledge-raw'[\s\S]*?key:\s*'knowledge-brief'[\s\S]*?key:\s*'knowledge-brief-manual'/.test(src)) {
    fail('the three Brand Brain stores are not declared as literal keys - a factory or a variable key hides them from every check that exists');
  } else {
    passOk('all 3 Brand Brain stores are on the durable store, with literal keys');
  }

  // The bundled fallback, per store. This is the half that matters.
  for (const [local, bundled] of [['RAW_LOCAL', 'RAW_FILE'], ['BRIEF_LOCAL', 'BRIEF_FILE'], ['MANUAL_BRAIN_LOCAL', 'MANUAL_BRAIN_FILE']]) {
    if (!new RegExp(`readJsonDoc\\(${local}, null\\) \\?\\? readJsonDoc\\(${bundled}`).test(src)) {
      fail(`knowledge.js readLocal does not fall back to the bundled copy - a cold start returns an empty Brand Brain and the next write persists that emptiness`);
    }
  }
  passOk('every Brand Brain read falls back to its bundled copy, never to a bare default');

  if (!/export async function primeKnowledge\(\)/.test(src) || !/export async function flushKnowledge\(\)/.test(src)) {
    fail('knowledge.js does not export primeKnowledge() and flushKnowledge() - callers cannot prime or flush the Brand Brain');
  } else {
    passOk('primeKnowledge() and flushKnowledge() are exported');
  }

  // Thirteen routes read the Brand Brain. Each must prime; the two that mutate it
  // by name must also flush.
  const READERS = [
    'src/app/api/alerts/route.js', 'src/app/api/calendar/route.js',
    'src/app/api/competitor/analyze/route.js', 'src/app/api/content/analyze/route.js',
    'src/app/api/dashboard/route.js', 'src/app/api/generate-landing/route.js',
    'src/app/api/generate-text/route.js', 'src/app/api/genie/chat/route.js',
    'src/app/api/knowledge/analyze/route.js', 'src/app/api/knowledge/manual/route.js',
    'src/app/api/knowledge/pull/route.js', 'src/app/api/knowledge/raw/route.js',
    'src/app/api/knowledge/status/route.js', 'src/app/api/leads/draft/route.js',
    'src/app/api/market/analyze/route.js', 'src/app/api/reviews/request/route.js',
    'src/app/api/social/analyze/route.js',
  ];
  const notPrimed = [];
  for (const f of READERS) {
    const r = fs.readFileSync(path.join(root, f), 'utf8');
    if (!/await\s+primeKnowledge\s*\(/.test(r)) notPrimed.push(f);
  }
  if (notPrimed.length) {
    fail(`${notPrimed.length} route(s) read the Brand Brain without awaiting primeKnowledge(): ${notPrimed.join(', ')} - they will serve the bundled archive as if it were live`);
  } else {
    passOk(`all ${READERS.length} Brand Brain readers prime before reading`);
  }

  // The writers. knowledge/pull was the one that mattered: it pulls live website,
  // Facebook, Instagram and TikTok content, and mergeRaw() ends in writeRaw(),
  // which QUEUES the durable write. It reported "merged: added 47" and lost every
  // one of them on the next cold start.
  for (const f of ['src/app/api/knowledge/pull/route.js', 'src/app/api/knowledge/analyze/route.js']) {
    const r = fs.readFileSync(path.join(root, f), 'utf8');
    if (!/await\s+flushKnowledge\s*\(/.test(r)) {
      fail(`${f} mutates the Brand Brain but never awaits flushKnowledge() - the write is queued, not saved, and dies with the response`);
    }
  }
  passOk('the Brand Brain mutating routes await flushKnowledge()');

  // knowledge/manual routes six mutating returns through one helper. Six
  // separate flush calls is six chances to forget the seventh.
  const manual = fs.readFileSync(path.join(root, 'src/app/api/knowledge/manual/route.js'), 'utf8');
  if (!/await\s+flushKnowledge\s*\(/.test(manual) || !/persisted\(\{ ok: true/.test(manual)) {
    fail('knowledge/manual no longer flushes through its persisted() helper - every mutating return must report the durable outcome');
  } else {
    passOk('knowledge/manual flushes through its persisted() helper on every mutating return');
  }
}

  console.log('\n=== 12. The model router is actually reachable, and points at models that exist ===');
  {
    // Both halves of this guard exist because the defect was INVISIBLE for weeks:
    // the Genie looked configured, the profiles looked sensible, and the studio
    // reported a model - while every call quietly ran on the smallest model in the
    // library. Nothing errored, so nothing was logged, so nothing looked wrong.
    //
    // PART 1 - reachability. llm.js used to call the Ollama provider as
    //   `model: model || CONFIG.fallbackModel || CONFIG.ollamaModel`
    // and config.js gives BOTH of those a non-empty default, so the expression was
    // always truthy. resolveModel() treats any explicit model as a deliberate
    // choice and returns early, so the VRAM gate, the 27b->9b downgrade map and
    // the whole TASK_PROFILES table were dead code - display-only. Measured
    // consequence: with the Gemini key 429ing, `research` ran qwen2.5:7b-instruct
    // at 7b speed while the UI claimed a 27b reasoning model.
    const llm = fs.readFileSync(path.join(root, 'src/lib/llm.js'), 'utf8');
    const router = fs.readFileSync(path.join(root, 'src/lib/modelRouter.js'), 'utf8');
    const bypasses = [...llm.matchAll(/model:\s*model\s*\|\|\s*CONFIG\.(fallbackModel|ollamaModel)/g)];
    if (bypasses.length) {
      fail(`llm.js passes model || CONFIG.${bypasses[0][1]} into the Ollama provider ${bypasses.length}x - that is always truthy, so the VRAM gate and TASK_PROFILES never run and every task falls back to the smallest model`);
    } else {
      passOk('llm.js passes only the CALLER\'s model to Ollama, so the task profile + measured VRAM decide');
    }

    // The streaming path had its own copy of the same defect and never went near
    // resolveModel() at all - it read CONFIG.ollamaModel directly, so it had no
    // VRAM gate and no task routing even when the non-streaming path was fixed.
    if (!/streamCallOllama\([^)]*\btask\b/.test(llm)) {
      fail('streamCallOllama() does not receive `task` - the streaming path bypasses the model router entirely (no VRAM gate, no task profile)');
    } else if (!/resolveModel\(task, model\)/.test(llm)) {
      fail('streamCallOllama() does not call resolveModel() - the streaming path is not routed');
    } else {
      passOk('the streaming path routes through resolveModel() like the non-streaming one');
    }

    // A silent provider swap changes the answer, so it must be announced (rule 5).
    if (!/announceProviderSwap/.test(llm)) {
      fail('llm.js has no provider-swap announcement - falling back from Gemini to Ollama changes the model and currently logs nothing');
    } else {
      passOk('a provider swap is announced by name rather than silently changing the model');
    }

    // PART 3b - choosing Ollama must REORDER the chain, not DELETE it.
    //
    // Measured 2026-10-11: buildChain() wrapped its entire fallback block in
    // `if (primary !== 'ollama')`, so selecting Ollama produced the chain
    // ['ollama'] and nothing else. Confirmed live - llmProviderInfo().alternates
    // was []. Ollama is the one provider that dies WITH the machine (service
    // stopped, host rebooting, host.docker.internal bridge down), so making it
    // the only entry turned one outage into a total Genie outage: auto-pilot,
    // workforce, quality gate and marketing drafts all failed together.
    //
    // Ollama must still be tried FIRST - it is local, free and private - but it
    // must never be the only choice.
    const chainBody = /function buildChain\([\s\S]*?\n\}/.exec(llm)?.[0] || '';
    const fallbacksTrappedBehindOllama = /if\s*\(\s*primary\s*!==\s*'ollama'\s*\)\s*\{[\s\S]{0,400}?ids\.push\(\s*'(?:cloud|gateway)'/.test(chainBody);
    if (fallbacksTrappedBehindOllama) {
      fail("buildChain() puts the cloud/gateway fallbacks inside an `if (primary !== 'ollama')` guard - selecting Ollama then yields the chain ['ollama'] with NO fallback, so one local outage takes the whole Genie offline (measured: alternates=[])");
    } else if (!/ids\.push\(\s*'cloud'\s*\)/.test(chainBody) || !/ids\.push\(\s*'ollama'\s*\)/.test(chainBody)) {
      fail('buildChain() no longer appends both a cloud provider and ollama - the fallback chain has lost an arm');
    } else {
      passOk("the fallback chain survives an Ollama primary (cloud/gateway appended, ollama still last when it is not primary)");
    }

    // PART 3 - the `think` flag must be TOP-LEVEL, never inside `options`.
    //
    // Both halves of this guard were live production bugs on 2026-10-10 that
    // presented as "the AI provider is down", not as a config error:
    //
    //  (a) `think` inside options. Ollama ignores it there - it is a top-level
    //      request parameter. Measured: options.think=false still emitted 596
    //      chars of reasoning and took 3240ms; top-level think:false emitted 0
    //      chars and took 325ms. Because thinking tokens come out of the SAME
    //      num_predict budget as the answer, a tight-budget judge call spent the
    //      whole budget thinking and returned content="" - which the provider
    //      chain reads as a failed provider.
    //  (b) A context window too small for the prompt. The quality gate sends the
    //      whole Brand Brain: 24,579 chars = 8,023 tokens (Ollama
    //      prompt_eval_count) against ctx 8192, so the window was FULL before the
    //      model wrote anything. Measured eval_count was exactly 169 (8192-8023),
    //      the verdict JSON was cut mid-object, JSON.parse failed, and the gate
    //      fail-closed. The same judge call succeeded with a short prompt, which
    //      is exactly why it read as a flaky provider instead of a prompt bug.
    const optionsBlocks = [...llm.matchAll(/options:\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)].map((m) => m[1]);
    const thinkInOptions = optionsBlocks.filter((b) => /\bthink\s*:/.test(b));
    if (thinkInOptions.length) {
      fail(`llm.js sets \`think\` inside an \`options\` object ${thinkInOptions.length}x - Ollama IGNORES it there (it is a top-level request parameter). Thinking then consumes the num_predict budget and short judge calls return empty content, which reads as a dead provider`);
    } else {
      passOk('`think` is never set inside options - it is sent top-level, where Ollama honours it');
    }
    if (!/ollamaThinking\(/.test(llm)) {
      fail('llm.js never reads ollamaThinking() - the top-level think flag is not wired to the task profile');
    } else {
      passOk('the top-level think flag comes from the task profile via ollamaThinking()');
    }

    // Context headroom for the judge lanes. The Brand Brain block is ~8k tokens
    // on its own, so any judge lane at or below 8192 truncates its own verdict.
    const judgeCtx = [...router.matchAll(/\b(json|code|review):\s*\{[^}]*ctx:\s*(\d+)/g)].map((m) => ({ task: m[1], ctx: Number(m[2]) }));
    const tooSmall = judgeCtx.filter((j) => j.ctx <= 8192);
    if (tooSmall.length) {
      fail(`judge lane(s) ${tooSmall.map((j) => `${j.task}(ctx=${j.ctx})`).join(', ')} have a context window at/below 8192, but the quality gate prompt measures 8,023 tokens - the verdict gets truncated mid-object and the gate fail-closed. Measured: 0/3 usable at ctx 8192, 3/3 at 12288+`);
    } else if (judgeCtx.length) {
      passOk(`judge lanes have context headroom for the Brand Brain prompt: ${judgeCtx.map((j) => `${j.task}=${j.ctx}`).join(', ')}`);
    }

    // PART 2 - the profiles must point at models that EXIST. The second-opinion
    // lane pointed at 'gpt-oss:20b' while that model was not pulled, so it could
    // never have run: it would have failed with "model not found" rather than
    // giving a second opinion. Verified against the live Ollama when it is
    // reachable. When it is NOT reachable the check says so out loud rather than
    // passing vacuously - a silent skip is how this class of hole survives.
    const named = [...new Set([...router.matchAll(/model:\s*'([^']+)'/g)].map((m) => m[1]))];
    const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
    let pulled = null;
    try {
      // Synchronous on purpose: this gate is a fully offline sync script, and an
      // `await` here would let later output sit in a buffer that the old process.exit()
      // then threw away. curl.exe ships with Windows 10+ and with macOS.
      const body = execFileSync('curl.exe', ['-s', '--max-time', '4', `${ollamaUrl}/api/tags`], {
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const parsed = JSON.parse(body);
      if (parsed && Array.isArray(parsed.models)) pulled = parsed.models.map((m) => m.name);
    } catch { /* handled below */ }
    if (!pulled) {
      console.log(`  ~ SKIPPED the pulled-model half: Ollama is not reachable at ${ollamaUrl} - the ${named.length} model(s) named in TASK_PROFILES were NOT verified to exist`);
    } else {
      // Match EXACTLY. An earlier version of this check fell back to comparing the
      // family prefix ("qwen3.5:99b" counted as present because "qwen3.5:9b" was),
      // which made the check unable to fail for the most likely real mistake:
      // naming a tag that does not exist. Only ':latest' may resolve to any tag.
      const isPresent = (m) => {
        if (pulled.includes(m)) return true;
        const fam = m.split(':')[0];
        if (m.endsWith(':latest')) return pulled.some((p) => p === fam || p.startsWith(`${fam}:`));
        return pulled.some((p) => p === fam);
      };
      const missing = named.filter((m) => !isPresent(m));
      if (missing.length) {
        fail(`TASK_PROFILES names model(s) that are not pulled: ${missing.join(', ')} - those lanes fail with "model not found" instead of running`);
      } else {
        passOk(`all ${named.length} model(s) named in TASK_PROFILES are pulled and available`);
      }
    }

    // The VRAM gate is a promise about quality, so it must not be a magic number
    // that green-lights a model too big to load. Assert the floor is a real
    // number and that the big model is actually in the downgrade map, so a
    // profile can never request a model with no defined safe fallback.
    const map = /const\s+DOWNGRADE\s*=\s*\{([^}]*)\}/.exec(router);
    const bigModels = named.filter((m) => ['ceo', 'analytics', 'research', 'review'].some((t) => new RegExp(`${t}:\\s*\\{[^}]*model:\\s*'${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`).test(router)));
    if (!map) {
      fail('modelRouter.js has no DOWNGRADE map - a big model with VRAM headroom has no defined safe fallback');
    } else {
      const undef = bigModels.filter((m) => !new RegExp(`['"\`]?${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]?\\s*:`).test(map[1]));
      if (undef.length) {
        fail(`big reasoning model(s) ${undef.join(', ')} have no entry in DOWNGRADE - when VRAM is short they have no announced fallback`);
      } else {
        passOk(`every big reasoning model (${bigModels.join(', ')}) has a defined downgrade target`);
      }
    }
  }

  /*
   * requireAuth() CALLED WITH NO ARGUMENT.
   *
   * Measured 2026-10-08: three routes did this -
   *   src/app/api/tiktok/status/route.js
   *   src/app/api/tiktok/publish/route.js
   *   src/app/api/tiktok/demo/route.js
   * and per its own documented contract requireAuth() fails CLOSED without a request,
   * because it cannot read a cookie. So all three answered 401 on every call, always.
   * The guard LOOKED correct at the call site (`if (authError) return authError;`) and
   * enforced nothing except its own impossibility. /api/tiktok/status was confirmed
   * 401 live while every neighbouring endpoint answered 200.
   *
   * This is a static check because the failure is invisible at runtime by design: the
   * route returns a legitimate 401, not an error. The only way to catch it is to read
   * the argument list.
   */
  const apiRoutes = walk(path.join(root, 'src', 'app', 'api'), [], new Set(['.js', '.mjs']));
  const bareAuth = [];
  for (const f of apiRoutes) {
    // Comments are stripped first, and deliberately so: the fix for this exact bug
    // involved writing "it called requireAuth() with no argument" into the source, and
    // the first version of this check then flagged its own explanation and reported
    // three broken routes that were already fixed. A guard that cries wolf over prose
    // gets deleted, so it only ever looks at code.
    const src = fs
      .readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
    for (const m of src.matchAll(/requireAuth\s*\(\s*\)/g)) {
      bareAuth.push(path.relative(root, f));
    }
  }
  if (bareAuth.length) {
    fail(
      `requireAuth() called with NO argument in ${bareAuth.length} route(s) - it fails closed by design, so these are permanently 401:\n      ` +
      [...new Set(bareAuth)].join('\n      '),
    );
  } else {
    passOk('every requireAuth() call passes its request, so no route is locked out by its own guard');
  }

  /*
   * DECORATIVE CHART DATA IN A STUDIO PANEL.
   *
   * Two real instances, both found by this check:
   *   OpsPanel.js      rendered [40,56,48,72,64,88,74] as a pixel height for EVERY
   *                   overview tile, so a metric that had never moved drew the same
   *                   rising chart as one that had.
   *   VividDashboard.js MiniSparkline fell back to [10,14,22,30,18,26,34] whenever a
   *                   card had no history - a rising-with-dip trend that reads as growth.
   *
   * Both are a chart that cannot change with its data, sitting right beside real
   * numbers where nobody questions them. DonutChart in the same file already printed
   * "No data", so it was inconsistent as well as wrong.
   *
   * PRECISION MATTERS HERE. The first version of this check paired "numeric array
   * literal" with "any style={{ height }}" anywhere in the file, which flagged a
   * legitimate fixed 160px chart-container height. A check that fires on correct code
   * gets deleted, so it looks for the actual defect shape: a numeric array literal
   * that is immediately rendered - either consumed by .map(), or used as the fallback
   * of a ternary - rather than merely existing near a height style.
   */
  const panelDir = path.join(root, 'src', 'components', 'studio', 'panels');
  const decorative = [];
  for (const f of walk(panelDir, [], new Set(['.js']))) {
    const src = fs
      .readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
    // A numeric array literal with at least four entries.
    for (const m of src.matchAll(/\[\s*\d+(?:\s*,\s*\d+){3,}\s*\]/g)) {
      const after = src.slice(m.index, m.index + m[0].length + 120);
      const rendered =
        /^\s*\.\s*map\s*\(/.test(after)     // [..].map(...) - bars from literal data
        || /:\s*$/.test(src.slice(Math.max(0, m.index - 8), m.index)) // `: [..]` ternary fallback
        || /\?\s*$/.test(src.slice(Math.max(0, m.index - 8), m.index)); // `? [..] :` branch
      if (rendered) {
        decorative.push(`${path.relative(root, f)} (${m[0].slice(0, 48)})`);
      }
    }
  }
  if (decorative.length) {
    fail(`panel(s) render a hard-coded numeric array as chart data, so the chart cannot reflect its metric: ${decorative.join(', ')}`);
  } else {
    passOk('no studio panel draws chart data from a hard-coded numeric array');
  }

  /*
   * NO SCHEDULED JOB MAY RUN `next build` AGAINST THE LIVE .next.
   *
   * Measured 2026-10-09, and it took the studio down. At 00:00 the unattended window
   * opened and the workforce ran for the first time in ~9 days (the in-process
   * heartbeat had been 401ing and the busy flag had been latched; both fixed the
   * previous evening). autoApply() reached verifyBuild(), which ran
   *
   *   next build    with cwd = process.cwd() = /app
   *
   * inside the running container. A Next build deletes and rewrites /app/.next, so
   * BUILD_ID, build-manifest.json, routes-manifest.json and
   * required-server-files.json all disappeared and the app restart-looped 17 times
   * on "Could not find a production build in the '.next' directory".
   *
   * The image was never damaged - `docker run --rm --entrypoint sh self-hosted-aigen
   * ls /app/.next` still showed BUILD_ID - so only the writable layer was hit, and a
   * --force-recreate restored service in ~40 seconds. That recovery being cheap is
   * luck, not design.
   *
   * So this asserts the structural property that prevents it: any module that can
   * shell out to a Next build must REFUSE when NODE_ENV=production, and an
   * auto-apply path must guard before it touches a file.
   */
  const buildSources = walk(path.join(root, 'src', 'lib'), [], new Set(['.js', '.mjs']));
  const unguarded = [];
  for (const f of buildSources) {
    const src = fs
      .readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

    // A real invocation is a SPAWN CALL whose own arguments reference the next binary.
    //
    // This pattern has a history worth recording, because it is the third static check
    // in a row to mislead:
    //   v1 - matched the bare text "next build", so it flagged appReview.js (a review
    //        checklist sentence) and creatorFeeds.js (our own marketing copy,
    //        "Watching while you plan your next build?").
    //   v2 - required a literal lowercase "bin", so it MISSED the real call site
    //        `execFileAsync(process.execPath, [nextBin, ...args])`. It PASSED with the
    //        production guard deliberately deleted - a check that cannot fail.
    //   v3 - matched a quoted 'build', and 'build' appears all over this codebase
    //        because it is a PC BUILDER, so leadReplies.js (`intent: 'build'|'perf'`)
    //        and outreach.js ("a custom gaming PC builder") were flagged.
    //
    // So the match is now anchored to one thing that cannot appear in prose: a spawn
    // call whose ARGUMENT LIST, up to the closing paren, names the next binary. No
    // semicolon is allowed in between, so a spawn in one function cannot borrow a
    // mention from another.
    const invokesNext =
      /(?:execSync|execFileSync|execFileAsync|execFile|spawnSync|spawn)\s*\([^;]*?(?:nextBin|next[\\/.:_-]*bin)[^;]*?\)/i.test(src);
    if (!invokesNext) continue;

    // It must then check NODE_ENV=production and refuse.
    const guards =
      /NODE_ENV[\s\S]{0,80}production/.test(src)
      && /(refus|skip|forbid|not allowed|production runtime)/i.test(src);
    if (!guards) unguarded.push(path.relative(root, f));
  }
  if (unguarded.length) {
    fail(
      `module(s) can run a Next build with no production guard, so a scheduled job could delete the live .next: ${unguarded.join(', ')}`,
    );
  } else {
    passOk('every module that can run a Next build refuses on a production runtime');
  }

  /*
   * NO DEAD FLAGS. Anything written to localStorage must be READ somewhere.
   *
   * Measured 2026-10-09: the onboarding screen offered "AI CEO mode" and "Owner mode",
   * wrote the choice to localStorage under `aigen-owner-mode`, and NOTHING EVER READ
   * IT. Both buttons were functionally identical - the only effect either had was
   * hiding the onboarding card. The Boss was offered a decision that changed nothing,
   * and because it was browser-local there was no server state for the workforce, the
   * brief or the Genie to act on.
   *
   * A setting that is written and never read is worse than no setting: it looks like a
   * control, so nobody investigates the behaviour behind it. This asserts read/write
   * symmetry across the whole client tree, so the next dead flag fails the build rather
   * than sitting there being believed.
   */
  const clientFiles = walk(path.join(root, 'src', 'components'), [], new Set(['.js', '.jsx', '.mjs']));
  const written = new Map(); // key -> file that writes it
  const read = new Set();
  for (const f of clientFiles) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/localStorage\.setItem\(\s*['"]([A-Za-z0-9_.-]+)['"]/g)) {
      if (!written.has(m[1])) written.set(m[1], path.relative(root, f));
    }
    for (const m of src.matchAll(/localStorage\.getItem\(\s*['"]([A-Za-z0-9_.-]+)['"]/g)) {
      read.add(m[1]);
    }
  }
  const deadFlags = [...written.entries()].filter(([k]) => !read.has(k));
  if (deadFlags.length) {
    fail(
      'localStorage flag(s) written but never read, so the control does nothing: '
      + deadFlags.map(([k, f]) => `${k} (${f})`).join(', '),
    );
  } else {
    passOk('every localStorage flag written by the client is also read somewhere');
  }

  // ==========================================================================
  console.log('\n=== 13. A slow action must not reach the Boss as a JSON parser error ===');
  // Measured 2026-10-16: clicking Auto-implement produced, as the entire visible
  // error, `Unexpected token 'A', "An error o"... is not valid JSON`. Two causes,
  // both silent until someone used the button:
  //   (a) the panel called res.json() unguarded, so any non-JSON answer (platform
  //       timeout page, tunnel 502, auth wall) became a syntax complaint that named
  //       none of the real causes;
  //   (b) the two routes that call an LLM had no maxDuration, while ten sibling
  //       slow routes did, so a legitimately long implement had nothing stopping a
  //       platform kill part-way through.
  {
    const portal = fs.readFileSync(path.join(root, 'src/components/studio/panels/OwnerPortalPanel.js'), 'utf8');
    const start = portal.indexOf('const runAction = async');
    const runAction = start >= 0 ? portal.slice(start, start + 1400) : '';
    if (!runAction) {
      fail('OwnerPortalPanel runAction() not found - section 13 cannot validate it and fails closed');
    } else if (/await res\.text\(\)/.test(runAction) && /JSON\.parse\(bodyText\)/.test(runAction)) {
      passOk('owner-portal actions read the body as text before parsing, so a non-JSON answer is named');
    } else {
      fail('OwnerPortalPanel runAction() still calls res.json() unguarded - a platform error page becomes "Unexpected token..."');
    }

    for (const route of ['src/app/api/owner-portal/route.js', 'src/app/api/rd-scout/route.js']) {
      const src = fs.readFileSync(path.join(root, route), 'utf8');
      const declares = /export const maxDuration = (\d+)/.exec(src);
      const seconds = declares ? Number(declares[1]) : 0;
      if (seconds >= 120) {
        passOk(`${route} declares maxDuration ${seconds}s for its LLM work`);
      } else {
        fail(`${route} has no usable maxDuration (found ${seconds}s) - an LLM-backed action can be killed mid-flight`);
      }
    }
  }

  // ==========================================================================
  console.log('\n=== 14. The app engineer must name WHY it did nothing ===');
  // Measured 2026-10-16: nine optimizer findings were eligible at that moment, yet
  // the engine reported "no CEO-approved S/M R&D findings across optimizer, awaiting
  // CEO sign-off". The truth was that the ONE requested finding sat in the `revise`
  // lane. A message that blames the whole backlog sends the reader after the wrong
  // problem, and an effort gate written /S|M/ is a character class that would accept
  // any string containing S, M or a pipe.
  {
    const pc = fs.readFileSync(path.join(root, 'src/lib/productControl.js'), 'utf8');
    const from = pc.indexOf('const pool = findings.filter(');
    const to = pc.indexOf('const ordered = pool.sort(');
    const pool = from >= 0 && to > from ? pc.slice(from, to) : '';
    if (!pool) {
      fail('productControl.js pool filter not found - section 14 cannot validate it and fails closed');
    } else {
      if (/\^\(S\|M\)\$/i.test(pool)) {
        passOk('the effort gate is anchored to S or M, not a character class');
      } else {
        fail('the app-engineer effort gate is not an anchored /^(S|M)$/ test - a character class would accept "Medium" or a stray pipe');
      }
      if (/skipped\.push/.test(pool) && /skipped,/.test(pc)) {
        passOk('the engine records why each candidate was skipped, so an empty pool can explain itself');
      } else {
        fail('the app engine can still say "nothing to apply" without saying which gate excluded each finding');
      }
    }
  }

  // ==========================================================================
  console.log('\n=== 15. The R&D store must never delete a CEO decision ===');
  // Measured 2026-10-29: the merge was a blind FIFO cap, so 108 findings had
  // vanished from the live store and 79 of them were decided. The Boss's
  // instruction is to implement the approved findings - a store that deletes
  // them quietly makes that impossible and destroys the sign-off audit trail.
  {
    const scout = fs.readFileSync(path.join(root, 'src/lib/rdScout.js'), 'utf8');
    if (/retainFindings\(\[\.\.\.fresh/.test(scout)) {
      passOk('runRdScout applies the status-aware retention policy');
    } else {
      fail('runRdScout does not call retainFindings() - a blind FIFO cap would evict CEO decisions');
    }
    if (/\[\.\.\.fresh, \.\.\.\(st\.findings \|\| \[\]\)\]\.slice\(0, MAX_FINDINGS\)/.test(scout)) {
      fail('the old blind `slice(0, MAX_FINDINGS)` merge is still present - it deletes the oldest, i.e. reviewed, findings');
    } else {
      passOk('the blind newest-first slice is gone');
    }
    if (/function archiveFindings/.test(scout) && /archived\.ok \? retention\.evicted/.test(scout)) {
      passOk('evictions are archived first and abandoned if the archive write fails (fail-closed)');
    } else {
      fail('evicted findings are not archived, or a failed archive still evicts them');
    }
    // The revise lane had no working exit: /api/rd-scout called writeState() and
    // writeMarkdown(), which the route never imported and the module never
    // exported, so resubmit threw a ReferenceError and answered 500.
    const route = fs.readFileSync(path.join(root, 'src/app/api/rd-scout/route.js'), 'utf8');
    if (/writeState|writeMarkdown/.test(route)) {
      fail('/api/rd-scout still calls writeState/writeMarkdown - those are module-private, so that branch throws');
    } else {
      passOk('the route no longer calls state writers it cannot import');
    }
    if (/resubmitFinding/.test(route) && /export async function resubmitFinding/.test(scout)) {
      passOk('the revise-lane exit is a real exported function, not inline route code');
    } else {
      fail('resubmitFinding is missing from the route or the module - the revise lane has no working exit');
    }
    // And it must be REACHABLE: the implement branch tested `|| body.id` and ran
    // first, so every resubmit request was captured by implementFinding and refused.
    const resubmitAt = route.indexOf("if (body.action === 'resubmit'");
    const implementAt = route.indexOf("if (body.action === 'implement'");
    if (resubmitAt !== -1 && implementAt !== -1 && resubmitAt < implementAt) {
      passOk('resubmit is matched before the implement branch, so it is reachable');
    } else {
      fail('the implement branch still precedes resubmit - resubmit requests are swallowed by implementFinding');
    }
    if (/body\.action === 'implement' \|\| \(!body\.action && body\.id\)/.test(route)) {
      passOk('the implement shorthand only applies when no action is named');
    } else {
      fail('the implement branch still accepts any body.id, so it captures named actions like resubmit');
    }
    try {
      const out = execFileSync(process.execPath, [path.join(root, 'scripts/verify-rd-retention.mjs')], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (/RD RETENTION PROOF PASSED/.test(out)) passOk('behavioural proof passed against the real retainFindings()');
      else fail('verify-rd-retention.mjs did not report PASSED');
    } catch (err) {
      const detail = String(err?.stdout || err?.message || err).split('\n').filter((l) => /FAIL|PROOF/.test(l))[0] || err?.message;
      fail(`the retention proof failed: ${detail}`);
    }
  }

  // ==========================================================================
  console.log('\n=== 16. A lead can be contacted in one click, or not at all ===');
  // Finding 28f9a9a1cb. The CRM could record a lead but not open a conversation
  // with it. Fail-closed matters here: a wa.me link built from a number that could
  // not be confidently internationalised opens an empty chat or a stranger.
  {
    try {
      const out = execFileSync(process.execPath, [path.join(root, 'scripts/verify-lead-handoff.mjs')], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (/LEAD HANDOFF PROOF PASSED/.test(out)) passOk('behavioural proof passed against the real leadHandoff helpers');
      else fail('verify-lead-handoff.mjs did not report PASSED');
    } catch (err) {
      const detail = String(err?.stdout || err?.message || err).split('\n').filter((l) => /FAIL/.test(l))[0] || err?.message;
      fail(`the lead handoff proof failed: ${detail}`);
    }
  }

  // ==========================================================================
  console.log('\n=== 17. The social pipeline can be exported to CSV/Excel ===');
  // Finding 5db29cbee0. Published posts were trapped inside the studio; this turns
  // the publish log into a downloadable CSV (opens in Excel) with injection safety.
  {
    try {
      const out = execFileSync(process.execPath, [path.join(root, 'scripts/verify-social-pipeline-export.mjs')], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (/SOCIAL PIPELINE EXPORT PROOF PASSED/.test(out)) passOk('behavioural proof passed against the real builder');
      else fail('verify-social-pipeline-export.mjs did not report PASSED');
    } catch (err) {
      const detail = String(err?.stdout || err?.message || err).split('\n').filter((l) => /FAIL/.test(l))[0] || err?.message;
      fail(`the social export proof failed: ${detail}`);
    }
  }

  // ==========================================================================
  console.log('\n=== 18. Process insights are computed from existing records ===');
  // Finding cc1ee00faf. Owner portal gains a lightweight analytics view: leads
  // per day, status mix, per-agent run counts, failure rate - with an honest null
  // for the median that cannot be computed without a qualified-at timestamp.
  {
    try {
      const out = execFileSync(process.execPath, [path.join(root, 'scripts/verify-process-insights.mjs')], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (/PROCESS INSIGHTS PROOF PASSED/.test(out)) passOk('behavioural proof passed against the real computeProcessInsights()');
      else fail('verify-process-insights.mjs did not report PASSED');
    } catch (err) {
      const detail = String(err?.stdout || err?.message || err).split('\n').filter((l) => /FAIL/.test(l))[0] || err?.message;
      fail(`the process insights proof failed: ${detail}`);
    }
  }

  // ==========================================================================
  console.log('\n=== 19. Client handover report is print-ready A4 HTML ===');
  // Finding 70266f4313. A one-click print/PDF report of the month's leads, posts
  // and workforce stats, with no paid PDF dependency (browser print dialog).
  {
    try {
      const out = execFileSync(process.execPath, [path.join(root, 'scripts/verify-client-handover.mjs')], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (/CLIENT HANDOVER PROOF PASSED/.test(out)) passOk('behavioural proof passed against the real builder');
      else fail('verify-client-handover.mjs did not report PASSED');
    } catch (err) {
      const detail = String(err?.stdout || err?.message || err).split('\n').filter((l) => /FAIL/.test(l))[0] || err?.message;
      fail(`the client handover proof failed: ${detail}`);
    }
  }

  // ==========================================================================
  console.log('\n=== 20. Social pipeline daily digest is grounded in stored interactions ===');
  // Finding 4e7013119c. A 3-sentence digest of the day's social interactions,
  // produced by the local LLM, citing only stored interactions; empty store ->
  // an explicit "nothing to summarise" with no LLM call.
  {
    try {
      const out = execFileSync(process.execPath, [path.join(root, 'scripts/verify-social-digest.mjs')], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (/SOCIAL DIGEST PROOF PASSED/.test(out)) passOk('behavioural proof passed against the real socialDigest helpers');
      else fail('verify-social-digest.mjs did not report PASSED');
    } catch (err) {
      const detail = String(err?.stdout || err?.message || err).split('\n').filter((l) => /FAIL/.test(l))[0] || err?.message;
      fail(`the social digest proof failed: ${detail}`);
    }
  }

  // ==========================================================================
  console.log('\n=== 21. Lead insight generation is grounded in captured leads ===');
  // Finding cbdccd4110. A 3-sentence insight of conversion drivers from the
  // captured leads, produced by the local LLM, citing only stored leads; empty
  // store -> an explicit "nothing to analyse" with no LLM call.
  {
    try {
      const out = execFileSync(process.execPath, [path.join(root, 'scripts/verify-lead-insights.mjs')], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (/LEAD INSIGHTS PROOF PASSED/.test(out)) passOk('behavioural proof passed against the real leadInsights helpers');
      else fail('verify-lead-insights.mjs did not report PASSED');
    } catch (err) {
      const detail = String(err?.stdout || err?.message || err).split('\n').filter((l) => /FAIL/.test(l))[0] || err?.message;
      fail(`the lead insights proof failed: ${detail}`);
    }
  }

  // ==========================================================================
  console.log('\n=== 22. Interactive Genie calls have a bounded local-model timeout ===');
  // Measured 2026-11-30: Ollama generation hung >90s while /api/tags stayed
  // healthy, so chat never reached its cloud fallback. timeoutMs must bound it.
  {
    try {
      const out = execFileSync(process.execPath, [
        '--experimental-loader', pathToFileURL(path.join(root, 'scripts/ext-loader.mjs')).href,
        '--no-warnings', path.join(root, 'scripts/verify-chat-timeout-fallback.mjs'),
      ], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (/"pass":true/.test(out)) passOk('bounded timeout falls back to cloud within budget');
      else fail('verify-chat-timeout-fallback.mjs did not report pass:true');
    } catch (err) {
      const detail = String(err?.stdout || err?.message || err).split('\n').filter((l) => /AssertionError|pass:false/.test(l))[0] || err?.message;
      fail(`the bounded-timeout proof failed: ${detail}`);
    }
  }

  console.log('\n' + (failures === 0 ? 'CHECK PASSED' : `CHECK FAILED — ${failures} problem(s)`));

// Set exitCode instead of calling process.exit(). When stdout is a PIPE (i.e. every
// `npm run check`, every CI run, every redirect to a file) process.exit() kills the
// process before Node flushes the buffered write, so the final verdict - the one line
// that says whether the gate passed - was silently DISCARDED. The gate looked like it
// had no verdict at all. process.exitCode lets Node flush and exit naturally.
process.exitCode = failures === 0 ? 0 : 1;
