import fs from 'node:fs';
import path from 'node:path';

/**
 * Zero-side-effect method check.
 *
 * POSTing an empty body at 51 POST-only routes would be the obvious test, and it
 * is the dangerous one: /api/schedule/tick with an empty payload can run every
 * due job, /api/social/publish can publish, /api/mail/send can email a customer.
 * Probing those would breach the draft-first mandate and the brand's promise,
 * so they are never runtime-probed.
 *
 * Instead this compares, statically:
 *   - what the ROUTE declares it handles, against
 *   - what the FRONTEND actually calls it with.
 * A caller sending POST to a route that only exports GET is a genuine wiring
 * break, and finding it costs no side effects at all.
 */
const SRC = process.cwd();

// 1. declared methods per route
const API_ROOT = path.join(SRC, 'src', 'app', 'api');
const routes = new Map();
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (e.name === 'route.js') {
      const rel = path.relative(API_ROOT, f).split(path.sep).join('/').replace(/\/route\.js$/, '');
      const url = '/api/' + rel;
      const src = fs.readFileSync(f, 'utf8');
      const methods = [...new Set([...src.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]))];
      // normalise dynamic segments so /api/agents/[name] matches callers
      const norm = url.replace(/\[[^\]]+\]/g, ':p');
      routes.set(norm, { url, methods, file: rel });
    }
  }
})(API_ROOT);

// 2. what the frontend calls
const callers = [];
(function walkSrc(d) {
  if (!fs.existsSync(d)) return;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git', '.local', 'public'].includes(e.name)) continue;
    const f = path.join(d, e.name);
    if (e.isDirectory()) walkSrc(f);
    else if (/\.(js|jsx|ts|tsx)$/.test(e.name)) {
      const src = fs.readFileSync(f, 'utf8');
      // fetch('/api/...', { method: 'POST' }) and fetch(`/api/...`, ...)
      // The URL is captured as a WHOLE quoted string - a backtick template is
      // read to its closing backtick, not to the first quote inside it. Using
      // [^`'"]+ inside a template truncated every `${cond ? '?x=1' : ''}` URL
      // at that inner quote, so the captured text ended mid-interpolation and
      // the interpolation could never be resolved afterwards.
      const re = /fetch\(\s*(`[^`]*`|'[^']*'|"[^"]*")\s*(?:,\s*\{([^}]*)\})?/g;
      let m;
      while ((m = re.exec(src))) {
        const rawUrl = m[1].slice(1, -1);
        // ${'?refresh=1' : ''}  a QUERY string  -> drop it, the prefix is the route
        // ${agent.name}          a PATH SEGMENT -> substitute :p, it IS the route
        // Bluntly truncating at the first ${ made /api/agents/${name} collapse
        // to "/api/agents/", which then reported three DELETE/PUT method
        // mismatches against a route that handles neither.
        const resolved = rawUrl.replace(/\$\{([^}]*)\}/g, (_, expr) => (expr.includes('?') ? '' : ':p'));
        const opts = m[2] || '';
        const mm = /method\s*:\s*['"](\w+)/.exec(opts);
        callers.push({
          file: path.relative(SRC, f).split(path.sep).join('/'),
          url: resolved.split('?')[0],
          method: (mm ? mm[1] : 'GET').toUpperCase(),
        });
      }
    }
  }
})(path.join(SRC, 'src'));

const mismatch = [];
const unknown = [];
// An unmatched call is only excusable if it is NOT our own route. "May be built
// URLs or intentional" was a shrug that covered a real defect: a frontend
// calling /api/foo that does not exist is a wiring break, full stop. Third-party
// hosts (Ollama, ComfyUI, Graph API, Google) are not ours to check, so they are
// reported informationally and never fail the run.
const external = [];
let matched = 0;

// A resolved :p standing in for a whole origin+path (e.g. `${CONFIG.ollamaUrl}/api/chat`)
// or a URL that names a host is not a call into this app's /api tree.
const isExternal = (u) => /^(https?:)?\/\//.test(u) || /^[a-z0-9-]+:\/\//i.test(u) || !u.startsWith('/api/');

for (const c of callers) {
  const norm = c.url.replace(/\[\.{3}\]/g, ':p');
  const key = norm.replace(/\/$/, '') || norm;
  const route = routes.get(key);
  if (!route) {
    (isExternal(c.url) ? external : unknown).push(c);
    continue;
  }
  matched++;
  if (!route.methods.includes(c.method)) {
    mismatch.push({ ...c, route: route.url, declared: route.methods.join(',') || 'NONE' });
  }
}

console.log(`routes discovered   : ${routes.size}`);
console.log(`frontend api calls  : ${callers.length}`);
console.log(`matched to a route  : ${matched}`);
console.log(`our routes, no match: ${unknown.length}`);
console.log(`third-party calls   : ${external.length}`);
console.log(`METHOD MISMATCHES   : ${mismatch.length}`);

for (const m of mismatch) {
  console.log(`  ${m.method} ${m.url}`);
  console.log(`      route ${m.route} declares [${m.declared}]`);
  console.log(`      called from ${m.file}`);
}

if (unknown.length) {
  console.log('\nBROKEN - a call to one of our own /api routes that does not exist:');
  const seen = new Set();
  for (const u of unknown) {
    const k = u.method + ' ' + u.url;
    if (seen.has(k)) continue;
    seen.add(k);
    console.log(`  ${u.method} ${u.url}  (${u.file})`);
  }
}

if (external.length) {
  console.log('\nthird-party calls (informational, not checked):');
  const seen = new Set();
  for (const u of external) {
    const k = u.method + ' ' + u.url;
    if (seen.has(k)) continue;
    seen.add(k);
    console.log(`  ${u.method} ${u.url}  (${u.file})`);
  }
}

process.exit(mismatch.length + unknown.length === 0 ? 0 : 1);