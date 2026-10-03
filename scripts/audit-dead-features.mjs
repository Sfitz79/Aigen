/**
 * Systemic audit for the three failure patterns found on 2026-10-02.
 *
 * These are the shapes that make a feature LOOK built and BE dead:
 *
 *   STUB   - a route returns hardcoded [] / null / {} for panels it claims to
 *            serve, so the UI renders "zero data" forever with no error anywhere.
 *            Ops Centre shipped with funnel/retention/seo/support literally
 *            written as empty arrays.
 *
 *   DEAD CREDENTIAL - an env var is configured in production but no code reads
 *            it. GA4_PROPERTY_ID was set on Vercel for 3 days while zero source
 *            files called the GA4 API at all.
 *
 *   BUNDLE IO - a direct fs read/write of a path under process.cwd()/public/,
 *            bypassing runtimeStore. Reads see only the bundled seed and never
 *            a runtime value; writes die with EROFS on Vercel.
 *
 * Run: node scripts/audit-dead-features.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const apiDir = path.join(root, 'src', 'app', 'api');
const libDir = path.join(root, 'src', 'lib');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

const rel = (p) => path.relative(root, p).replace(/\\/g, '/');
const routes = walk(apiDir);
const libs = walk(libDir);

// ---------------------------------------------------------------- STUB ---
console.log('=== 1. STUB PANELS (hardcoded empty data in a response) ===\n');
const stubHits = [];
for (const f of routes) {
  const src = fs.readFileSync(f, 'utf8');
  // A key assigned an empty array/null inside a NextResponse.json body.
  const re = /\b([a-zA-Z][\w]*)\s*:\s*(\[\]|\{\}|null)\s*[,}]/g;
  let m;
  while ((m = re.exec(src))) {
    const [, key, val] = m;
    // ignore obvious non-payload values
    if (/^(req|res|next|opts|options|headers|body|json|data|ctx)$/i.test(key)) continue;
    stubHits.push({ file: rel(f), line: src.slice(0, m.index).split('\n').length, key, val });
  }
}
if (!stubHits.length) console.log('  none found');
for (const h of stubHits) console.log(`  ${h.file}:${h.line}  ${h.key}: ${h.val}`);

// ---------------------------------------------------- DEAD CREDENTIAL ---
console.log('\n=== 2. ENV VARS SET IN PRODUCTION BUT NEVER READ BY CODE ===\n');
// env names that appear in .env.example (i.e. intended to be configurable)
const declared = new Set();
const envFiles = ['.env.example', '.env.local', '.env'].filter((f) => fs.existsSync(path.join(root, f)));
for (const f of envFiles) {
  for (const line of fs.readFileSync(path.join(root, f), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]{3,})\s*=/);
    if (m) declared.add(m[1]);
  }
}
const codeBlob = [...routes, ...libs].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const neverRead = [];
for (const name of [...declared].sort()) {
  // referenced anywhere in src/, or via CONFIG[key] lookup by string literal
  const used = new RegExp(`\\b${name}\\b`).test(codeBlob);
  if (!used) neverRead.push(name);
}
if (!neverRead.length) console.log('  none - every declared env var is referenced in src/');
else for (const n of neverRead) console.log(`  ${n}`);

// ----------------------------------------------------------- BUNDLE IO ---
console.log('\n=== 3. BUNDLE IO (direct fs on process.cwd()/public, bypasses runtimeStore) ===\n');
const bundleHits = [];
for (const f of [...routes, ...libs]) {
  const src = fs.readFileSync(f, 'utf8');
  const usesRuntime = /runtimeStore|writeRuntimeJson|readRuntimeJson|writableDir|writePath/.test(src);
  const re = /(readFileSync|writeFileSync|mkdirSync|writeFile|mkdir)\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    const lineNo = src.slice(0, m.index).split('\n').length;
    const line = src.split('\n')[lineNo - 1] || '';
    const touchesBundle = /process\.cwd\(\)|CONTENT_DIR|PUBLIC_DIR|__dirname|'public'|"public"/.test(line);
    if (touchesBundle && !usesRuntime) bundleHits.push({ file: rel(f), line: lineNo, code: line.trim().slice(0, 100) });
  }
}
if (!bundleHits.length) console.log('  none - every bundle-path write goes through runtimeStore');
else for (const h of bundleHits) console.log(`  ${h.file}:${h.line}  ${h.code}`);

console.log(`\n=== SUMMARY ===`);
console.log(`  routes scanned      : ${routes.length}`);
console.log(`  lib files scanned   : ${libs.length}`);
console.log(`  stub assignments    : ${stubHits.length}`);
console.log(`  unread env vars     : ${neverRead.length}`);
console.log(`  bundle IO bypasses  : ${bundleHits.length}`);
console.log('\nEvery number above is a place where the UI can look healthy and the data is not.');
