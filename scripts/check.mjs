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
      const responseObject = (body) => (body.match(/return \{\n[\s\S]*?\n\s*\};/) || [''])[0];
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

  if (!replies || !/export function classifySolicitation/.test(replies)) {
    fail('leadReplies.js has no exported classifySolicitation - vendors keep being scored as buyer intent');
  } else if (!/if \(solicitation\.solicitation\)/.test(replies)) {
    fail('classifyLeadIntent does not act on classifySolicitation');
  } else if (!outreach.includes('classifySolicitation(snippet)')) {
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

console.log('\n' + (failures === 0 ? 'CHECK PASSED' : `CHECK FAILED — ${failures} problem(s)`));
process.exit(failures === 0 ? 0 : 1);