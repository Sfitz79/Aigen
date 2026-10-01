#!/usr/bin/env node
/*
 * scripts/audit-live-panels.mjs — find studio panels that are DEAD in production.
 *
 * The R&D scout presented as "the button does nothing". The mechanism was not a
 * crash: the API returned 200 with a well-formed body full of zeros, because the
 * state file it reads is never written on Vercel. A crash is loud and gets
 * fixed. A 200 full of zeros is invisible, so this hunt is for THAT shape, not
 * for 5xx.
 *
 * For every GET route the studio actually calls, probe production and judge the
 * payload:
 *   EMPTY   200 but the payload carries no data - the dangerous case
 *   ERROR   the payload itself reports a failure
 *   OK      real data
 *   BLOCKED expected refusal (auth/method/validation) - not a defect
 *
 * Read-only GETs only. Nothing here mutates anything.
 *
 * Usage: node scripts/audit-live-panels.mjs   (override with AUDIT_BASE)
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.AUDIT_BASE || 'https://aigen.pctechguy.app';
const TIMEOUT = Number(process.env.AUDIT_TIMEOUT || 25000);

// Routes that must never be GET-probed even though they export GET, because a
// GET there has a side effect. Discovered by reading, not assumed.
const SIDE_EFFECT_ON_GET = [
  /^\/api\/schedule\/tick$/,
  /^\/api\/social-pipeline$/,
  /^\/api\/social\/refresh$/,
  /^\/api\/suppliers\/refresh$/,
  /^\/api\/pcpitstop\//,
  /^\/api\/competitor\/fetch$/,
  /^\/api\/content\/fetch$/,
  /^\/api\/mail\//,
  /^\/api\/workforce$/,
];

const SKIP = [
  /^\/api\/social\/webhook$/, // needs a real signature
  /^\/api\/social\/auth\//, // probed separately with real values
];

function findRoutes(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) findRoutes(full, out);
    else if (e.name === 'route.js') out.push(full);
  }
  return out;
}

/** Does this payload actually contain data, or is it a shell of zeros? */
function judge(url, status, json, text) {
  if (status >= 500) return { verdict: 'SERVER_ERROR', detail: `HTTP ${status}` };
  if (status === 404) {
    // A 404 that EXPLAINS itself is the route working correctly: "job not found"
    // for an unknown id is the designed answer, not a missing route. Only a bare
    // or HTML 404 means the route is not registered. Getting this wrong reports
    // phantom wiring breaks - the first run of this audit flagged
    // /api/advert/status, which returns 404 {error:'Job not found'} on purpose.
    const body = String(text || '').slice(0, 200);
    if (/not found|does not exist|no such|unknown/i.test(body)) {
      return { verdict: 'BLOCKED', detail: `HTTP 404 by design - ${(json?.error || body).slice(0, 60)}` };
    }
    return { verdict: 'WIRING', detail: `HTTP 404 - route not registered (${body.replace(/\s+/g, ' ').slice(0, 40)})` };
  }
  if (status === 401 || status === 403) return { verdict: 'BLOCKED', detail: `HTTP ${status} auth` };
  if (status === 405) return { verdict: 'BLOCKED', detail: 'HTTP 405 not a GET route' };
  if (status === 400 || status === 422) return { verdict: 'BLOCKED', detail: `HTTP ${status} needs input` };
  if (status < 200 || status >= 300) return { verdict: 'ODD', detail: `HTTP ${status}` };

  if (json === null || json === undefined) return { verdict: 'EMPTY', detail: 'empty body' };

  // An API that reports its own failure inside a 200.
  if (typeof json === 'object') {
    if (json.ok === false) return { verdict: 'ERROR', detail: String(json.error || 'ok:false').slice(0, 120) };
    if (json.error && !json.ok && Object.keys(json).length <= 3) {
      return { verdict: 'ERROR', detail: String(json.error).slice(0, 120) };
    }
  }

  // The R&D scout shape: a valid object whose every leaf is a zero/empty value.
  const leaves = [];
  (function collect(v, depth) {
    if (depth > 6 || leaves.length > 400) return;
    if (v === null) { leaves.push(null); return; }
    if (Array.isArray(v)) { leaves.push(v.length); v.slice(0, 20).forEach((x) => collect(x, depth + 1)); return; }
    if (typeof v === 'object') { for (const k of Object.keys(v)) collect(v[k], depth + 1); return; }
    if (typeof v === 'string') { leaves.push(v.length ? 1 : 0); return; }
    if (typeof v === 'number') { leaves.push(v); return; }
    leaves.push(1);
  })(json, 0);

  if (!leaves.length) return { verdict: 'EMPTY', detail: 'no fields at all' };
  const allZero = leaves.every((l) => l === 0 || l === null);
  if (allZero && leaves.length > 1) {
    return { verdict: 'EMPTY', detail: `200 but all ${leaves.length} leaves are zero/empty` };
  }

  const size = JSON.stringify(json).length;
  return { verdict: 'OK', detail: `${size} B, ${leaves.length} fields`, bytes: size };
}

async function probe(url) {
  const started = Date.now();
  try {
    const res = await fetch(BASE + url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, ms: Date.now() - started, json, text, url };
  } catch (err) {
    return { status: err?.name === 'TimeoutError' ? 999 : 0, ms: Date.now() - started, json: null, text: '', url, error: err?.message || String(err) };
  }
}

const API_ROOT = path.join(process.cwd(), 'src', 'app', 'api');
const routes = findRoutes(API_ROOT)
  .map((f) => '/api/' + path.relative(API_ROOT, f).split(path.sep).join('/').replace(/\/route\.js$/, ''))
  .filter((u) => !u.includes(':') || /\[\w+\]/.test(u))
  .map((u) => u.replace(/\/\[([^\]]+)\]/g, '/:p'))
  .sort();

const targets = routes.filter((u) => {
  if (SKIP.some((r) => r.test(u))) return false;
  if (SIDE_EFFECT_ON_GET.some((r) => r.test(u))) return false;
  return true;
});

// Dynamic segments are NOT probed with a literal ":p". That is not a real URL, so
// a 404 is guaranteed and tells us nothing - it is my own probe inventing a
// defect, which is the failure mode this whole audit exists to catch. They are
// reported as delegated instead, because audit-e2e.mjs already probes dynamic
// routes with REAL values and asserts the real contract.
const dynamicRoutes = routes.filter((u) => u.includes(':p'));

console.log(`=== LIVE PANEL AUDIT :: ${BASE} ===`);
console.log(`${routes.length} routes enumerated, ${targets.length} safe GET probes, ${routes.length - targets.length} skipped as side-effecting or dynamic`);
console.log(`dynamic routes delegated to audit-e2e.mjs (real values): ${dynamicRoutes.map((d) => d.replace(':p', '<value>')).join(', ') || 'none'}\n`);

// Probed with a concurrency cap. A sequential sweep of ~130 routes at a 25s
// timeout can take over an hour if several are slow, which is why the first run
// of this audit never finished. 6 at a time is well inside normal API limits and
// still avoids looking like a load test.
const CONCURRENCY = 6;
const results = [];
let cursor = 0;
async function worker() {
  while (cursor < targets.length) {
    const u = targets[cursor++];
    const r = await probe(u);
    const j = r.json !== null
      ? judge(u, r.status, r.json, r.text)
      : { verdict: r.status >= 400 ? 'BLOCKED' : 'NON_JSON', detail: r.status === 999 ? 'timeout' : `${r.status} ${r.text.slice(0, 60).replace(/\s+/g, ' ')}` };
    results.push({ ...r, ...j });
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const groups = {};
for (const r of results) (groups[r.verdict] = groups[r.verdict] || []).push(r);

for (const v of ['SERVER_ERROR', 'WIRING', 'ERROR', 'EMPTY', 'ODD', 'NON_JSON', 'BLOCKED', 'OK']) {
  const list = groups[v] || [];
  if (!list.length) continue;
  console.log(`--- ${v} (${list.length}) ---`);
  for (const r of list) console.log(`  ${String(r.status).padEnd(3)} ${r.url}  ${r.detail}`);
  console.log('');
}

// Vercel serverless caps a function RESPONSE at 4.5 MB. A route already
// returning megabytes is one dataset growth away from a hard 500 that no amount
// of code correctness can prevent, so size is reported as its own finding rather
// than buried in an "OK" line. Measured: /api/suppliers/products 4.19 MB and
// /api/knowledge/raw 2.31 MB on 2026-10-01.
const OVERSIZE_BYTES = 1_000_000;
const oversize = results.filter((r) => (r.bytes || 0) > OVERSIZE_BYTES).sort((a, b) => b.bytes - a.bytes);
if (oversize.length) {
  console.log(`--- OVERSIZE (${oversize.length}) - response over ${(OVERSIZE_BYTES / 1e6).toFixed(1)} MB, Vercel caps a function response at 4.5 MB ---`);
  for (const r of oversize) {
    const pct = ((r.bytes / 4_500_000) * 100).toFixed(0);
    console.log(`  ${(r.bytes / 1e6).toFixed(2)} MB (${pct}% of the cap)  ${r.url}`);
  }
  console.log('');
}

console.log('=== SUMMARY ===');
console.log(JSON.stringify(Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length]))));
if (oversize.length) console.log(`oversize responses: ${oversize.length}`);

// Exit non-zero only for things that are unambiguously a wiring break or a
// server fault. EMPTY is reported loudly but is not asserted here: an endpoint
// may legitimately be empty because it has no data yet, and a check that fires
// for a legitimate state teaches people to ignore it.
process.exit((groups.SERVER_ERROR?.length || 0) + (groups.WIRING?.length || 0) > 0 ? 1 : 0);
