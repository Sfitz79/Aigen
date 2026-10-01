#!/usr/bin/env node
/*
 * scripts/audit-live-post.mjs — exercise POST handlers that nothing has ever
 * called, using a payload that MUST be rejected.
 *
 * The GET sweep proves a route is registered. It says nothing about whether the
 * POST body actually parses, or whether the handler throws on its first line.
 * A route that has never been exercised in production is exactly where a typo
 * hides until a customer hits it.
 *
 * The payload is deliberately invalid: `{}` plus a junk key. A correct handler
 * validates and returns 4xx. So:
 *   4xx  -> the handler ran and rejected properly. GOOD.
 *   5xx  -> the handler THREW. That is a real defect and fails the run.
 *   2xx  -> it accepted junk. Either it has no validation, or worse, it acted.
 *
 * MUTATING ROUTES ARE NEVER PROBED. Publishing a post, emailing a lead, running
 * a schedule tick or disconnecting a live account is irreversible and some of
 * those handlers act on a partial payload. They are excluded by an explicit
 * deny-list and the exclusion is printed, so the gap is visible rather than
 * quietly absent.
 *
 * Usage: node scripts/audit-live-post.mjs   (override with AUDIT_BASE)
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.AUDIT_BASE || 'https://aigen.pctechguy.app';
const TIMEOUT = Number(process.env.AUDIT_TIMEOUT || 30000);

// Never POST-probe these. Matched against the URL.
//
// The rule is NOT "is it mutating by name" - it is "does this handler act on
// anything other than the request payload". A handler that validates its input
// and rejects junk cannot have side effects, so probing it is safe and valuable.
// A handler that IGNORES the payload and runs anyway will do its full job on
// every probe.
//
// MEASURED SIDE EFFECTS from probing routes that were wrongly left in the set
// on 2026-10-01, which is how they got identified:
//   /api/mail/scan          ran a real inbox scan: 80 messages read, 7 email
//                           leads filed into the CRM, 7 outreach items staged
//   /api/alerts            created real alert records
//   /api/citations         spent external AI citation probes
//   /api/knowledge/models  refreshed and rewrote the model intel file
//   /api/gpt/persona       spent an LLM call
// None of those sent anything to a customer (mail/scan replied:0 and stages for
// review rather than sending), but they are real state changes and are not
// acceptable to repeat on every audit run.
const NEVER_PROBE = [
  /publish/, /send/, /tick/, /apply/, /refresh/, /disconnect/, /cancel/,
  /delete/, /sync/, /run/, /demo/, /subscribe/, /messenger/, /whatsapp/,
  /compose/, /finalize/, /install/, /pull/, /upload/, /generate/, /chat/,
  /tts/, /media/, /approve/, /leads\/draft/, /scout/, /scout\//, /analyze/,
  /interact/, /outreach/, /request/, /landing/,
  // payload-ignoring handlers, proven by the run above
  /^\/api\/mail\//, /^\/api\/alerts$/, /^\/api\/citations$/,
  /^\/api\/knowledge\/models$/, /^\/api\/gpt\/persona$/, /^\/api\/review$/,
  /^\/api\/business\/plan$/, /^\/api\/aeo\/schema$/, /^\/api\/partnerships$/,
  /^\/api\/build\/csv$/, /^\/api\/auto-pilot\//,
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

const API_ROOT = path.join(process.cwd(), 'src', 'app', 'api');
const all = findRoutes(API_ROOT);

const posts = [];
const skipped = [];
for (const f of all) {
  const rel = path.relative(API_ROOT, f).split(path.sep).join('/').replace(/\/route\.js$/, '');
  const url = '/api/' + rel;
  if (rel.includes('[')) { skipped.push([url, 'dynamic segment']); continue; }
  const src = fs.readFileSync(f, 'utf8');
  if (!/export\s+(?:async\s+)?function\s+POST\b/.test(src)) continue;
  if (NEVER_PROBE.some((r) => r.test(url))) { skipped.push([url, 'mutating - never probed']); continue; }
  posts.push(url);
}
posts.sort();

console.log(`=== LIVE POST AUDIT :: ${BASE} ===`);
console.log(`${posts.length} POST routes probed with a deliberately invalid payload`);
console.log(`${skipped.length} POST routes deliberately NOT probed\n`);

const CONCURRENCY = 5;
const results = [];
let cursor = 0;

async function worker() {
  while (cursor < posts.length) {
    const url = posts[cursor++];
    const started = Date.now();
    try {
      const res = await fetch(BASE + url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ __audit_probe__: true, id: '__audit_probe__' }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
      const text = await res.text();
      const ms = Date.now() - started;
      const verdict =
        res.status >= 500 ? 'THREW'
        : res.status >= 400 ? 'rejected'
        : 'ACCEPTED_JUNK';
      results.push({ url, status: res.status, ms, verdict, detail: text.slice(0, 110).replace(/\s+/g, ' ') });
    } catch (err) {
      results.push({ url, status: err?.name === 'TimeoutError' ? 999 : 0, ms: Date.now() - started, verdict: err?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETFAIL', detail: String(err?.message || err).slice(0, 110) });
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

for (const v of ['THREW', 'TIMEOUT', 'NETFAIL', 'ACCEPTED_JUNK', 'rejected']) {
  const list = results.filter((r) => r.verdict === v);
  if (!list.length) continue;
  console.log(`--- ${v} (${list.length}) ---`);
  for (const r of list) console.log(`  ${String(r.status).padEnd(3)} ${r.ms}ms  ${r.url}  ${r.detail}`);
  console.log('');
}

console.log('=== NOT PROBED (mutating or dynamic) ===');
for (const [u, why] of skipped) console.log(`  ${u}  (${why})`);

const threw = results.filter((r) => r.verdict === 'THREW' || r.verdict === 'TIMEOUT');
console.log('\n=== SUMMARY ===');
console.log(JSON.stringify({
  probed: results.length,
  rejectedCleanly: results.filter((r) => r.verdict === 'rejected').length,
  acceptedJunk: results.filter((r) => r.verdict === 'ACCEPTED_JUNK').length,
  threw: threw.length,
  notProbed: skipped.length,
}));

process.exit(threw.length > 0 ? 1 : 0);
