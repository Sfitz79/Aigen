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
 * Usage:  node scripts/audit-e2e.mjs   (defaults to the Vercel-hosted app;
 *          override with AUDIT_BASE, e.g. http://localhost:3000 for local dev)
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.AUDIT_BASE || 'https://aigen.pctechguy.app';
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

function classify(url, entry) {
  const s = entry.status;
  if (s >= 200 && s < 400) return 'ok';
  if (s === 401 || s === 403 || s === 405 || s === 400 || s === 422) return 'expected';
  if (s === 404) {
    if (url.includes(':') && entry.hint) return 'expected';
    if (/job not found|does not exist/i.test(entry.hint || '')) return 'expected';
    return 'missing';
  }
  if (s === 999) return 'timeout';
  return 'broken';
}

/**
 * Enumerate real page URLs.
 *
 * This previously produced fake URLs like "/page.js", "/login/page.js" and
 * "/:tab/page.js" and then reported them as 404s - so the PAGES section was
 * reporting MY tool's breakage as three defects in the app. The old regex only
 * understood the app-router name ".page.js", which this project does not use.
 *
 * Two conventions are handled now:
 *   - app router: <dir>/page.js|jsx|ts|tsx  under src/app
 *   - pages router: <dir>/index.js under src/pages
 * The [tab] segment is resolved against the app's own STUDIO_TAB_IDS rather
 * than probed as the literal string ":tab".
 */
function pages() {
  const out = [];
  const add = (rel) => {
    // The trailing filename may have NO directory separator before it
    // (src/app/page.js -> "page.js"), so the group must be optional. Making it
    // required is what left a literal "/page.js" in the sweep.
    const stripped = rel.replace(/(^|[\\/])(page|index)\.(js|jsx|ts|tsx)$/, '');
    // Expand [tab] into every real tab BEFORE any ':' substitution runs.
    if (/(\[tab\])|(:tab\])/.test(stripped)) {
      for (const t of studioTabs()) out.push('/' + t);
      return;
    }
    let u = stripped
      .split(/[\\/]/)
      .filter(Boolean)
      .join('/');
    u = '/' + u;
    if (u !== '/') u = u.replace(/\/$/, '');
    out.push(u.replace(/\[([^\]]+)\]/g, ':$1'));
  };

  for (const root of ['src/app', 'src/pages']) {
    const base = path.join(process.cwd(), root);
    if (!fs.existsSync(base)) continue;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) {
          if (e.name === 'api' || e.name.startsWith('_')) continue;
          walk(full);
        } else if (/^(page|index)\.(js|jsx|ts|tsx)$/.test(e.name)) {
          add(path.relative(base, full).split(path.sep).join('/'));
        }
      }
    };
    walk(base);
  }
  return [...new Set(out)].sort();
}

/** The app's real tab list, straight from src/lib/studioTabs.js. */
function studioTabs() {
  const f = path.join(process.cwd(), 'src', 'lib', 'studioTabs.js');
  if (!fs.existsSync(f)) return ['home'];
  const src = fs.readFileSync(f, 'utf8');
  const start = src.indexOf('export const STUDIO_TAB_IDS = [');
  if (start === -1) return ['home'];
  const block = src.slice(start, src.indexOf('];', start));
  return [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

async function main() {
  const routes = findRoutePaths(API_ROOT).map(toUrl).sort();
  console.log(`=== API SURFACE SWEEP (${routes.length} routes, timeout ${TIMEOUT_MS}ms) ===`);
  const results = [];
  for (const url of routes) {
    const target = url === '/api/competitor/fetch' || url === '/api/content/fetch' || url === '/api/trends' ? `${url}?cache=1` : url;
    const r = await probe('GET', target);
    results.push({ url, ...r, cls: classify(url, r) });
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

  console.log('\n=== DYNAMIC PARAMS (real values, not the literal ":provider") ===');
  // The main sweep probes every route as a literal path, so a dynamic segment
  // arrives as the string ":provider". That proves the route exists but not
  // that the handler builds a correct URL from the value. These probe real
  // values and assert the actual OAuth contract.
  {
    const manual = async (url) => {
      try {
        const r = await fetch(BASE + url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
        return { status: r.status, location: r.headers.get('location') || '' };
      } catch (e) {
        return { status: 0, location: e?.message || String(e) };
      }
    };

    const oauth = [
      { p: 'reddit', host: 'reddit.com', extra: 'duration=permanent' },
      { p: 'facebook', host: 'facebook.com', extra: '' },
      { p: 'x', host: 'twitter.com', extra: 'code_challenge=' },
    ];
    for (const o of oauth) {
      const r = await manual(`/api/social/auth/${o.p}`);
      const redirects = r.status >= 300 && r.status < 400;
      const rightHost = r.location.includes(o.host);
      const callback = r.location.includes('social.pctechguy.app');
      const hasExtra = !o.extra || r.location.includes(o.extra);
      const ok = redirects && rightHost && callback && hasExtra;
      console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${o.p} -> ${r.status} ${rightHost ? '' : '[wrong host] '}${callback ? '' : '[callback not on social lane] '}${hasExtra ? '' : '[missing ' + o.extra + ']'}`);
      if (!ok) console.log(`         location: ${r.location.slice(0, 200)}`);
    }

    // Unknown provider must FAIL CLOSED, not fall through to some default.
    const bogus = await manual('/api/social/auth/notaprovider');
    console.log(`  ${bogus.status === 400 ? 'ok  ' : 'FAIL'} unknown provider -> ${bogus.status} (expect 400, must not redirect)`);

    // A callback with no code must not 500 or loop; it reports a clean error.
    const cb = await manual('/api/social/auth/reddit/callback');
    const cbOk = cb.status >= 300 && cb.status < 400 && cb.location.includes('social=error');
    console.log(`  ${cbOk ? 'ok  ' : 'FAIL'} callback with no code -> ${cb.status} ${cb.location.slice(0, 90)}`);

    // Non-dynamic sibling routes that take an id.
    const cases = [
      { url: '/api/agents/marketing_master', expect: 200, why: 'a real agent resolves' },
      { url: '/api/agents/nonexistent-agent-xyz', expect: 404, why: 'an unknown agent 404s, not a crash' },
      { url: '/api/crm/999999', expect: 405, why: 'crm [id] is PUT/DELETE only, so GET is refused' },
    ];
    for (const c of cases) {
      const r = await probe('GET', c.url);
      const ok = r.status === c.expect;
      console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${c.url} -> ${r.status} (expect ${c.expect}: ${c.why})`);
    }

    // DELIBERATELY NOT PROBED, and this is the point:
    //   /api/social/auth/[provider]/disconnect  (POST)
    // A POST there DISCONNECTS a live account. Probing it to "check the method"
    // would drop a real Facebook/X/TikTok connection from production. There is
    // no safe empty-body probe for it, so it is excluded by design and its
    // method is verified statically by scripts/audit-methods.mjs instead.
    console.log('  SKIPPED /api/social/auth/[provider]/disconnect (POST) - probing it would disconnect a live account');
  }

console.log('\n=== GENIE CHAT PROBES ===');
  // The route takes { messages: [{ role, content }] } and returns
  // 400 "No messages." for anything else, so the old probe ({ agent, message })
  // was testing our own bad payload rather than the chat path. Both branches
  // are exercised: the welcome shortcut and a real single-turn message.
  const chatProbes = [
    { label: 'genie welcome (no LLM needed)', body: { welcome: true } },
    { label: 'genie single-turn message', body: { messages: [{ role: 'user', content: 'ping' }] } },
    { label: 'genie rejects an empty payload', body: { message: 'ping' }, expectFail: true },
  ];
  for (const p of chatProbes) {
    const r = await probe('POST', '/api/genie/chat', p.body);
    // A 502 here means the AI provider is unavailable, which is the known
    // AI_GATEWAY_API_KEY blocker - an external dependency, not a wiring break.
    // Counting it as a failure would make this audit permanently red for a
    // reason that has nothing to do with the code, and would train us to ignore it.
    const degraded = r.status === 502;
    const good = p.expectFail ? r.status >= 400 : r.status === 200 || degraded;
    const tag = good ? (degraded ? 'DEGRADED' : 'ok      ') : 'FAIL    ';
    console.log(`  ${tag} ${r.status} ${p.label}  ${degraded ? '(AI provider down - not a wiring fault)' : r.hint}`);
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