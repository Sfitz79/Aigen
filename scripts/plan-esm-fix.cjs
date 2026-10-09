/**
 * Classifies every extensionless relative import before anything is rewritten.
 * A dry run: it resolves each specifier to the real file and reports what the fixer
 * WOULD do. Rewriting 327 imports on a guess is how you break 300 files at once, so
 * every one is proved resolvable first.
 */
const { readdirSync, readFileSync, statSync, existsSync } = require('node:fs');
const { join, dirname, resolve, relative } = require('node:path');

const ROOT = resolve(process.argv[2] || 'src');
const EXT_OK = /\.(js|mjs|cjs|json|node|css)$/;

function walk(d, o = []) {
  for (const n of readdirSync(d)) {
    if (n === 'node_modules' || n.startsWith('.')) continue;
    const p = join(d, n);
    let s; try { s = statSync(p); } catch { continue; }
    if (s.isDirectory()) walk(p, o);
    else if (/\.(js|mjs)$/.test(n)) o.push(p);
  }
  return o;
}

const plan = [];
const unresolved = [];

for (const f of walk(ROOT)) {
  const lines = readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const re = /(?:^|[\s;}])(?:import|export)\s+(?:[\s\S]*?\sfrom\s+)?['"](\.\.?\/[^'"]+)['"]/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const spec = m[1];
      if (EXT_OK.test(spec)) continue;
      const base = resolve(dirname(f), spec);
      let fixed = null;
      if (existsSync(base + '.js')) fixed = spec + '.js';
      else if (existsSync(base + '.mjs')) fixed = spec + '.mjs';
      else if (existsSync(join(base, 'index.js'))) fixed = spec + '/index.js';
      else if (existsSync(base) && statSync(base).isDirectory()) unresolved.push([f, i + 1, spec, 'directory with no index.js']);
      else unresolved.push([f, i + 1, spec, 'no matching file']);
      if (fixed) plan.push({ file: f, line: i + 1, from: spec, to: fixed });
    }
  });
}

console.log('=== RESOLUTION DRY RUN ===\n');
console.log('  files to change        :', new Set(plan.map((p) => p.file)).size);
console.log('  imports to rewrite     :', plan.length);
console.log('  to <spec>.js           :', plan.filter((p) => p.to === p.from + '.js').length);
console.log('  to <spec>/index.js     :', plan.filter((p) => p.to === p.from + '/index.js').length);
console.log('  UNRESOLVABLE           :', unresolved.length);
console.log('');
for (const [f, l, spec, why] of unresolved.slice(0, 12)) {
  console.log(`  UNRESOLVED ${relative(ROOT, f)}:${l}  '${spec}'  (${why})`);
}
if (!unresolved.length) console.log('  Every specifier resolves to a real file. Safe to rewrite.');
require('node:fs').writeFileSync(
  process.argv[3] || 'esm-fix-plan.json',
  JSON.stringify(plan, null, 0),
);
console.log('\n  plan written to', process.argv[3] || 'esm-fix-plan.json');
process.exit(unresolved.length ? 1 : 0);