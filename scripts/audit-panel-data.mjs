/**
 * STUDIO PANEL DATA-FLOW INTEGRITY AUDIT.
 *
 * WHY THIS EXISTS. The Boss reported the Automation panel showing empty Live/data
 * funnel, Review engine, Local SEO and Campaign ops, and said "I don't think the data
 * is correct in this panel". Two very different faults hide behind that sentence and
 * only measurement separates them:
 *
 *   A) the panel reads a store that holds nothing, so it is honestly empty and the
 *      real fix is upstream (run the job, connect the source);
 *   B) the panel reads the WRONG store, or a store whose durable copy was never
 *      primed, so it is empty while the data sits on disk - which is a bug and looks
 *      identical from the UI.
 *
 * A green panel is not evidence either way, so this reports, per panel: the HTTP
 * status, whether the session was actually accepted, the real collection sizes, and
 * - crucially - the size of the SAME data read straight off disk / out of the library.
 * Where the panel says 0 and the store says N, that is fault (B) and it is a bug.
 *
 * IT LOGS IN FOR REAL. Every /api route is behind the AUTH_PASSWORD gate in
 * src/proxy.js, so an unauthenticated audit returns 401 for every panel and reports
 * "everything is empty" - a completely fabricated finding. The session is obtained
 * from the real login endpoint, exactly as the browser does.
 *
 * Run: node scripts/audit-panel-data.mjs [baseUrl]
 * Env:  AIGEN_PASSWORD or STUDIO_PASSWORD (falls back to .env.local)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BASE = (process.argv[2] || process.env.AIGEN_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const ROOT = process.cwd();

const C = {
  reset: '\x1b[0m', dim: '\x1b[2m', red: '\x1b[31m', green: '\x1b[32m',
  yellow: '\x1b[33m', cyan: '\x1b[36m', bold: '\x1b[1m',
};

/* ------------------------------------------------------------------ login */

function readPassword() {
  const fromEnv = process.env.AIGEN_PASSWORD || process.env.STUDIO_PASSWORD;
  if (fromEnv) return fromEnv;
  const envFile = path.join(ROOT, '.env.local');
  if (fs.existsSync(envFile)) {
    const line = fs.readFileSync(envFile, 'utf8')
      .split(/\r?\n/)
      .find((l) => /^\s*AUTH_PASSWORD\s*=/.test(l));
    if (line) return line.replace(/^\s*AUTH_PASSWORD\s*=\s*/, '').trim().replace(/^["']|["']$/g, '');
  }
  return null;
}

const password = readPassword();
if (!password) {
  console.error(`${C.red}No AUTH_PASSWORD found in the environment or .env.local.${C.reset}`);
  console.error('The audit cannot authenticate, and an unauthenticated audit reports every panel as empty - which is a fabricated result, not a finding.');
  process.exit(2);
}

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json' },
  body: JSON.stringify({ password }),
});
if (!login.ok) {
  console.error(`${C.red}Login failed: HTTP ${login.status}${C.reset} ${await login.text().catch(() => '')}`);
  process.exit(2);
}
const cookie = (login.headers.getSetCookie?.() || [])
  .map((c) => c.split(';')[0])
  .join('; ');
if (!cookie) {
  console.error(`${C.red}Login returned 200 but set no session cookie.${C.reset}`);
  process.exit(2);
}

/* ------------------------------------------------------------------ fetch */

async function api(p) {
  const started = Date.now();
  try {
    const res = await fetch(`${BASE}${p}`, {
      headers: { cookie, accept: 'application/json' },
      signal: AbortSignal.timeout(180000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { path: p, status: res.status, ms: Date.now() - started, json, bytes: text.length, isJson: !!json };
  } catch (err) {
    return { path: p, status: 0, ms: Date.now() - started, error: String(err?.message || err) };
  }
}

/* --------------------------------------------------- on-disk ground truth */

/** Sizes the same collections straight off disk, bypassing every layer. */
function diskTruth() {
  const local = path.join(ROOT, '.local');
  const out = {};
  if (!fs.existsSync(local)) return out;
  for (const name of fs.readdirSync(local)) {
    if (!name.endsWith('.json')) continue;
    const full = path.join(local, name);
    try {
      const stat = fs.statSync(full);
      const doc = JSON.parse(fs.readFileSync(full, 'utf8'));
      out[name] = {
        bytes: stat.size,
        ageDays: +((Date.now() - stat.mtimeMs) / 86400000).toFixed(2),
        shape: Array.isArray(doc) ? `array(${doc.length})`
          : doc && typeof doc === 'object'
            ? Object.keys(doc).slice(0, 6).join(',')
            : typeof doc,
        // A quick count of the most useful array inside, whatever it is called.
        counts: Object.fromEntries(
          Object.entries(doc && typeof doc === 'object' && !Array.isArray(doc) ? doc : {})
            .filter(([, v]) => Array.isArray(v))
            .slice(0, 8)
            .map(([k, v]) => [k, v.length]),
        ),
      };
    } catch { /* unparseable file is itself worth knowing about */ }
  }
  return out;
}

/* ------------------------------------------------------------------ report */

const size = (v) => (Array.isArray(v) ? v.length : v === undefined || v === null ? '-' : typeof v === 'object' ? Object.keys(v).length : v);

/**
 * THE PANEL LIST IS DERIVED FROM THE PANEL SOURCE, NOT HAND-WRITTEN.
 *
 * The first run of this audit reported five 404 "errors" for /api/analytics,
 * /api/social, /api/reviews, /api/seo and /api/market. All five were MY bug: those
 * paths have no bare route.js - the real ones are /api/seo/overview,
 * /api/social/status, /api/reviews/request, /api/market/status and
 * /api/analytics/digest. Probing invented URLs and reporting the 404s as broken
 * panels would have been five fabricated findings, so the list below is now read out
 * of src/components/studio/panels/*.js, which is where the truth lives.
 */
function panelEndpoints() {
  const dir = path.join(ROOT, 'src/components/studio/panels');
  if (!fs.existsSync(dir)) return [];
  const found = new Map();
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.js')) continue;
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    // GET-shaped fetches only: `fetch('/api/x')` or `fetch('/api/x?...')`, with no
    // second argument carrying a method. A POST/PATCH/DELETE would mutate real state
    // during what is supposed to be a read-only audit.
    const re = /fetch\(\s*['"`](\/api\/[A-Za-z0-9/_[\]-]+)(\?[^'"`]*)?['"`]\s*\)/g;
    let m;
    while ((m = re.exec(src))) {
      const p = m[1];
      if (!found.has(p)) found.set(p, file.replace(/\.js$/, ''));
    }
  }
  return [...found.entries()].map(([p, panel]) => ({ path: p, panel }));
}

const PANELS = panelEndpoints();

console.log(`\n${C.bold}STUDIO PANEL DATA-FLOW AUDIT${C.reset}  ${C.dim}${BASE}${C.reset}\n`);

const findings = [];
const results = [];

const OPS_KEYS = ['overview', 'campaigns', 'funnel', 'retention', 'backlog', 'competitorIntel', 'advisor', 'seo', 'support', 'pipelineActivity'];

for (const panel of PANELS) {
  const r = await api(panel.path);
  results.push(r);
  const label = `${panel.panel}/${panel.path}`.slice(0, 40).padEnd(40);
  const statusColor = r.status === 200 ? C.green : r.status === 401 || r.status === 403 ? C.red : C.yellow;
  const head = `${statusColor}${r.status}${C.reset}`;
  if (!r.json) {
    console.log(`${label} ${head}  ${C.dim}non-JSON (${r.bytes}b)${C.reset}`);
    findings.push({ level: 'error', panel: panel.panel, what: `${panel.path} -> HTTP ${r.status} / non-JSON (${r.bytes}b)` });
    continue;
  }
  if (r.json.ok === false) {
    // 400 with a business-rule message means the route is REACHABLE and its auth
    // passed - it just needs a parameter this read-only probe cannot know.
    //
    // It was previously reported as an ERROR ("Authentication required", HTTP 401),
    // which was correct then and is the whole point: /api/tiktok/status used to call
    // requireAuth() with no request, so it answered 401 to everything. Distinguishing
    // the two keeps that regression visible without crying wolf on every
    // parameter-requiring endpoint.
    if (r.status === 400) {
      console.log(`${label} ${C.yellow}400${C.reset} ${String(r.ms).padStart(5)}ms  ${C.dim}reachable, needs a parameter: ${String(r.json.error || '').slice(0, 60)}${C.reset}`);
      continue;
    }
    console.log(`${label} ${head}  ${C.red}ok:false${C.reset} ${C.dim}${String(r.json.error || '').slice(0, 80)}${C.reset}`);
    findings.push({ level: 'error', panel: panel.panel, what: `${panel.path} ok:false - ${String(r.json.error || '(no reason)').slice(0, 120)}` });
    continue;
  }

  // Every array in the payload, so an empty section is visible wherever it lives.
  const arrays = Object.entries(r.json).filter(([, v]) => Array.isArray(v));
  const empties = arrays.filter(([, v]) => v.length === 0).map(([k]) => k);
  const parts = arrays.length
    ? arrays.slice(0, 6).map(([k, v]) => `${k}=${v.length}`).join(' ')
    : `${Object.keys(r.json).length} keys`;
  console.log(`${label} ${head} ${String(r.ms).padStart(5)}ms  ${C.dim}${parts}${C.reset}${empties.length ? `  ${C.yellow}empty: ${empties.join(',')}${C.reset}` : ''}`);
  if (empties.length) {
    findings.push({ level: 'info', panel: panel.panel, what: `${panel.path} returned empty arrays: ${empties.join(', ')}` });
  }
}

/* ------------------------------------------- the specific reported empties */

console.log(`\n${C.bold}REPORTED EMPTIES — are they honest?${C.reset}\n`);

const ops = results.find((r) => r.path === '/api/ops');
const overview = ops?.json?.overview || {};
const disk = diskTruth();

// Which of the four sections the Boss named are actually zero-length, and does the
// corresponding on-disk store agree that there is nothing?
const REPORTED = [
  { key: 'funnel', label: 'Live/data funnel', store: 'crm.json' },
  { key: 'retention', label: 'Review & retention engine', store: null },
  { key: 'seo', label: 'Local SEO & GBP', store: null },
  { key: 'campaigns', label: 'Campaign ops', store: null },
];

for (const item of REPORTED) {
  const n = size(ops?.json?.[item.key]);
  const empty = n === 0 || n === '-';
  if (!empty) {
    console.log(`  ${C.green}populated${C.reset}  ${item.label.padEnd(26)} ${n}`);
    continue;
  }
  // Empty in the panel. Now the only question that matters: is the store empty too?
  let verdict = 'NO SOURCE - the section has no builder at all; nothing can ever populate it';
  if (item.store) {
    const d = disk[item.store];
    if (!d) verdict = `no ${item.store} on disk to compare against`;
    else {
      const counts = Object.entries(d.counts || {});
      const total = counts.reduce((a, [, v]) => a + v, 0);
      verdict = total > 0
        ? `MISMATCH — ${item.store} holds ${total} record(s) but the panel shows 0. This is a BUG (wrong store or unprimed durable copy), not an honest empty.`
        : `consistent — ${item.store} also holds no records (${d.bytes}b, ${d.ageDays}d old)`;
    }
  }
  console.log(`  ${C.yellow}EMPTY   ${C.reset} ${item.label.padEnd(26)} ${n}`);
  console.log(`          ${C.dim}${verdict}${C.reset}`);
  findings.push({ level: 'info', panel: 'automation', what: `${item.label} is empty: ${verdict}` });
}

/* --------------------------------------------------------- hardcoded empties */

console.log(`\n${C.bold}HARD-CODED EMPTIES IN THE OPS ROUTE${C.reset}\n`);
const routeSrc = fs.readFileSync(path.join(ROOT, 'src/app/api/ops/route.js'), 'utf8');
for (const key of ['seo', 'support']) {
  const re = new RegExp(`^\\s*${key}:\\s*\\[\\],`, 'm');
  const literal = re.test(routeSrc);
  console.log(`  ${key.padEnd(10)} ${literal ? C.red + 'returned as a literal [] - permanently empty' : C.green + 'built from data'}${C.reset}`);
  if (literal) findings.push({ level: 'bug', panel: 'automation', what: `${key} is returned as a hard-coded [] in src/app/api/ops/route.js, so the section can never be populated.` });
}

/* --------------------------------------------- the CRM pipeline divergence */

console.log(`\n${C.bold}CRM PIPELINE — two stores, one concept${C.reset}\n`);
const crm = await api('/api/crm');
if (crm.json?.stores) {
  const s = crm.json.stores;
  console.log(`  serving from : ${crm.json.source}`);
  console.log(`  crm.json     : ${s.crmJson} lead(s)`);
  console.log(`  leads.csv    : ${s.leadsCsv} lead(s)`);
  console.log(`  ${s.diverged ? C.yellow + 'DIVERGED' : C.green + 'consistent'}${C.reset}  ${s.note}`);
  if (s.csvError) console.log(`  csv read error: ${s.csvError}`);
  if (s.diverged) findings.push({ level: 'bug', panel: 'crm', what: `Two lead stores disagree (crm.json ${s.crmJson} vs leads.csv ${s.leadsCsv}).` });
} else {
  console.log(`  ${C.yellow}no store provenance in /api/crm${C.reset} - a 0 there is ambiguous between "no leads" and "wrong file"`);
  findings.push({ level: 'bug', panel: 'crm', what: '/api/crm does not report which store it read, so an empty pipeline cannot be distinguished from a wrong-file read.' });
}

// The decorative sparkline check. OpsPanel used to render [40,56,48,72,64,88,74] as a
// pixel height for EVERY overview tile, so a metric that had never moved drew the same
// rising chart as one that had. It is a REGRESSION assertion now: the pattern must be
// gone. scripts/check.mjs enforces it at build time with the same intent; this keeps
// it visible in the panel audit too.
// Comments are stripped for the same reason scripts/check.mjs strips them: the fix
// required writing the old array into the source as an explanation, and the first
// version of this check then reported the fix as a regression.
const opsPanelSrc = fs
  .readFileSync(path.join(ROOT, 'src/components/studio/panels/OpsPanel.js'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
const decorativeBars = /\[40,\s*56,\s*48,\s*72,\s*64,\s*88,\s*74\]/.test(opsPanelSrc);
if (decorativeBars) {
  console.log(`  ${C.red}REGRESSED${C.reset} OpsPanel is drawing hard-coded pixel heights again`);
  findings.push({ level: 'bug', panel: 'automation', what: 'The hard-coded decorative bar array is back in OpsPanel.' });
} else {
  console.log(`  ${C.green}clean   ${C.reset} no hard-coded chart heights in OpsPanel`);
}

/* ----------------------------------- why is Campaign ops showing zero? */

console.log(`\n${C.bold}CAMPAIGN OPS — the filter against the real queue${C.reset}\n`);

// The ops route keeps only items whose status is 'scheduled' or 'pending'. The queue
// holds 60 items, so if the panel shows 0 the filter or the status vocabulary is
// wrong - NOT the queue being empty. Counted here rather than assumed.
const sched = await api('/api/schedule');
const items = Array.isArray(sched.json?.schedule) ? sched.json.schedule : [];
const byStatus = {};
for (const it of items) byStatus[it?.status || '(missing)'] = (byStatus[it?.status || '(missing)'] || 0) + 1;
console.log(`  queue total: ${items.length}`);
for (const [st, n] of Object.entries(byStatus).sort((a, b) => b[1] - a[1])) {
  console.log(`    ${String(n).padStart(3)}  ${st}`);
}
// The ops route previously kept only status 'scheduled'|'pending', which never occur,
// so Campaign ops rendered empty while 26 posts sat in `error`. This now asserts the
// FIXED contract: a non-empty queue must produce a non-empty campaign list, and the
// failure count must be carried through rather than filtered away.
const matched = items.filter((it) => ['scheduled', 'pending'].includes(it?.status)).length;
const shown = size(ops?.json?.campaigns);
const queue = ops?.json?.queueHealth || null;
console.log(`  queue total: ${items.length}`);
for (const [st, n] of Object.entries(byStatus).sort((a, b) => b[1] - a[1])) {
  console.log(`    ${String(n).padStart(3)}  ${st}`);
}
console.log(`  ops campaigns list: ${shown} item(s)`);
if (!queue) {
  console.log(`  ${C.red}REGRESSED${C.reset} /api/ops no longer returns queueHealth.`);
  findings.push({ level: 'bug', panel: 'automation', what: '/api/ops has lost queueHealth - the fix that made the publish failures visible was undone.' });
} else {
  console.log(`  queueHealth: total=${queue.total} failed=${queue.failed} inFlight=${queue.inFlight} causes=${(queue.failureCauses || []).length}`);
  if (items.length > 0 && shown === 0) {
    console.log(`  ${C.red}REGRESSED${C.reset} the queue holds ${items.length} post(s) and the panel still shows 0.`);
    findings.push({ level: 'bug', panel: 'automation', what: `Campaign ops empty again while the queue holds ${items.length} items.` });
  } else if (queue.failed > 0 && !overview?.failedPosts) {
    console.log(`  ${C.yellow}PARTIAL${C.reset} ${queue.failed} failed post(s) are queued but overview.failedPosts is absent.`);
    findings.push({ level: 'bug', panel: 'automation', what: 'queueHealth reports failures but overview.failedPosts is missing, so the headline tile still hides them.' });
  } else if (queue.failed > 0) {
    console.log(`  ${C.green}OK${C.reset} ${queue.failed} failed post(s) surfaced as overview.failedPosts, ${(queue.failureCauses || []).length} grouped cause(s)`);
  }
}

/* ------------------------------------------------------------- on-disk map */

console.log(`\n${C.bold}ON-DISK STORES (ground truth)${C.reset}\n`);
const rows = Object.entries(disk).sort((a, b) => b[1].bytes - a[1].bytes);
for (const [name, d] of rows.slice(0, 22)) {
  const stale = d.ageDays > 3 ? C.yellow : C.dim;
  console.log(`  ${stale}${d.bytes.toString().padStart(8)}b  ${String(d.ageDays).padStart(6)}d  ${name.padEnd(30)} ${C.dim}${JSON.stringify(d.counts)}${C.reset}`);
}

console.log(`\n${C.bold}FINDINGS${C.reset}\n`);
const bugs = findings.filter((f) => f.level === 'bug');
const errors = findings.filter((f) => f.level === 'error');
const infos = findings.filter((f) => f.level === 'info');
if (!findings.length) console.log(`  ${C.green}none${C.reset}`);
for (const f of errors) console.log(`  ${C.red}ERROR${C.reset} ${f.panel}: ${f.what}`);
for (const f of bugs) console.log(`  ${C.red}BUG  ${C.reset} ${f.panel}: ${f.what}`);
for (const f of infos) console.log(`  ${C.dim}note  ${f.panel}: ${f.what}${C.reset}`);
console.log(`\n  ${errors.length} error(s), ${bugs.length} bug(s), ${infos.length} note(s).\n`);
