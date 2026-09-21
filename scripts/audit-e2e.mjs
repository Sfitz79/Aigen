/* eslint-disable no-console */
/*
 * scripts/audit-e2e.mjs — full-surface wiring audit for the Studio.
 *
 * Sweeps EVERY route in src/app/api that ships a route.js, plus every page,
 * and classifies the response so wiring breaks surface at a glance:
 *   200-399  ← OK (or auth/method-expected: 401/403/405/400)
 *   404      ← route not registered / page missing  → WIRING BREAK
 *   500+     ← handler threw at request time        → WIRING BREAK
 *   timeout  ← handler hung                        → WIRING BREAK (or slow dep)
 *
 * GET is used because it is the cheapest non-mutating verb: a route that is
 * POST-only answers 405 (proves wiring) and never mutates. Genie chat + a few
 * read-only POST probes are included explicitly.
 *
 * Usage:  node scripts/audit-e2e.mjs   (dev server must be running on :3000)
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.AUDIT_BASE || 'http://localhost:3000';
const API_ROOT = path.join(process.cwd(), 'src', 'app', 'api');
const PAGE_ROOTS = [
  'src/app',
  'src/pages',
];

const TIMEOUT_MS = Number(process.env.AUDIT_TIMEOUT || 15000);

function findRoutePaths(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...findRoutePaths(full));
    else if (e.name === 'route.js') out.push(full);
  }
  return out;
}

function toUrl(routeFile) {
  const rel = path.relative(API_ROOT, routeFile).split(path.sep).join('/').replace(/\/route\.js$/, '');
  return '/api/' + rel.replace(/\[([^\]]+)\]/g, ':$1');
}

async function probe(method, url, body = null) {
  const started = Date.now();
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(BASE + url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text().catch(() => '');
    let hint = '';
    if (!res.ok && text && /json|html/.test(String(res.headers.get('content-type') || ''))) {
      const clean = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      hint = clean.slice(0, 160);
    }
    return { status: res.status, ms: Date.now() - started, hint };
  } catch (err) {
    return { status: err?.name === 'TimeoutError' ? 999 : 0, ms: Date.now() - started, hint: err?.message || String(err) };
  }
}

function classify(entry) {
  const s = entry.status;
  if (s >= 200 && s < 400) return 'ok';
  if (s === 401 || s === 403 || s === 405 || s === 400 || s === 422) return 'expected';
  if (s === 404) {
    if (entry.url.includes(':') && entry.hint) return 'expected';
    if (/job not found|does not exist/i.test(entry.hint)) return 'expected';
    return 'missing';
  }
  if (s === 999) return 'timeout';
  return 'broken';
}

function pages() {
  const out = [];
  for (const root of PAGE_ROOTS) {
    const base = path.join(process.cwd(), root);
    if (!fs.existsSync(base)) continue;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) {
          if (e.name.startsWith('api') || e.name.startsWith('_')) continue;
          walk(full);
        } else if (/\.(page|route)\.(js|jsx|ts|tsx)$/.test(e.name) || /^page\.(js|jsx|ts|tsx)$/.test(e.name)) {
          let rel = path.relative(base, full).split(path.sep).join('/');
          rel = rel
            .replace(/\.(page|route)\.(js|jsx|ts|tsx)$/, '')
            .replace(/^\/(page|route)\.(js|jsx|ts|tsx)$/, '')
            .replace(/\/?index(.page)?$/, '')
            .replace(/\[([^\]]+)\]/g, ':$1');
          out.push('/' + rel.replace(/\/$/, '') || '/');
        }
      }
    };
    walk(base);
  }
  return [...new Set(out)].sort();
}

async function main() {
  const routes = findRoutePaths(API_ROOT).map(toUrl).sort();
  console.log(`=== API SURFACE SWEEP (${routes.length} routes, timeout ${TIMEOUT_MS}ms) ===`);
  const results = [];
  for (const url of routes) {
    const target = url === '/api/competitor/fetch' || url === '/api/content/fetch' || url === '/api/trends' ? `${url}?cache=1` : url;
    const r = await probe('GET', target);
    results.push({ url, ...r, cls: classify(r) });
  }

  const groups = { ok: [], expected: [], missing: [], broken: [], timeout: [] };
  for (const r of results) groups[r.cls].push(r);

  for (const r of groups.ok) console.log(`  ✓ ${r.status} ${r.url}`);
  for (const r of groups.expected) console.log(`  ? ${r.status} ${r.url}  ${r.hint}`);
  for (const r of groups.missing) console.log(`  ✕ 404 ${r.url}`);
  for (const r of groups.broken) console.log(`  ✕ ${r.status} ${r.url}  ${r.hint}`);
  for (const r of groups.timeout) console.log(`  T ${r.url}  ${r.hint}`);

  console.log(`\n=== PAGES (${pages().length}) ===`);
  const pageBroke = [];
  for (const p of pages()) {
    const r = await probe('GET', p);
    if (!(r.status >= 200 && r.status < 400)) pageBroke.push({ p, ...r });
  }
  console.log(pageBroke.length ? pageBroke.map((x) => `  ✕ ${x.status} ${x.p}  ${x.hint}`).join('\n') : '  all pages OK');

  console.log('\n=== GENIE CHAT PROBES ===');
  const chatProbes = [
    { welcome: true, target: 'ceo' },
    { agent: 'aeo-foundations-architect', message: 'ping' },
  ];
  for (const body of chatProbes) {
    const r = await probe('POST', '/api/genie/chat', body);
    const label = body.welcome ? 'genie welcome' : 'genie message';
    console.log(`  ${label} → ${r.status}  ${r.hint}`);
  }

  const summary = {
    ok: groups.ok.length,
    expected: groups.expected.length,
    missing: groups.missing.length,
    broken: groups.broken.length,
    timeout: groups.timeout.length,
  };
  console.log('\n=== SUMMARY ===', JSON.stringify(summary));
  console.log('missing/broken/timeout routes:');
  for (const r of [...groups.missing, ...groups.broken, ...groups.timeout]) console.log(`  ✕ ${r.status} ${r.url}${r.hint ? '  — ' + r.hint : ''}`);
  const exit = groups.missing.length + groups.broken.length === 0 ? 0 : 1;
  process.exit(exit);
}

main().catch((e) => {
  console.error('audit crashed:', e);
  process.exit(2);
});