/**
 * Finds ESM relative imports with NO file extension.
 *
 * Why this breaks at all: package.json has no "type" field, so Node guesses per file.
 * A file containing `import` syntax gets reparsed as an ES module - and under ESM, a
 * relative import MUST include the file extension. `import './modelRouter'` works under
 * CommonJS and throws ERR_MODULE_NOT_FOUND under ESM. So the same source either works or
 * dies depending on how Node classified the entry file, which is why this surfaced as an
 * intermittent-looking production crash rather than an obvious build failure.
 */
const { readdirSync, readFileSync, statSync } = require('node:fs');
const { join, relative } = require('node:path');

const ROOT = process.argv[2] || join(__dirname, '..', 'src');
const EXT_OK = /\.(js|mjs|cjs|json|node|css)$/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, out);
    else if (/\.(js|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

const files = walk(ROOT);
const findings = [];
let esmFiles = 0;

for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const lines = src.split('\n');
  const usesImportSyntax = /^\s*(import\s|export\s|import\s*\{|import\s+\w+\s+from)/m.test(src);
  const usesRequire = /\brequire\s*\(/.test(src);
  if (usesImportSyntax) esmFiles++;

  lines.forEach((line, i) => {
    const re = /(?:^|[\s;}])(?:import|export)\s+(?:[\s\S]*?\sfrom\s+)?['"](\.\.?\/[^'"]+)['"]/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const spec = m[1];
      if (EXT_OK.test(spec)) continue;
      findings.push({ file: relative(ROOT, f), line: i + 1, spec });
    }
  });
}

console.log('=== ESM / CommonJS HYGIENE SCAN ===\n');
console.log('  files scanned            :', files.length);
console.log('  files using import syntax:', esmFiles);
console.log('  files also using require():', files.filter((f) => /\brequire\s*\(/.test(readFileSync(f, 'utf8'))).length);
console.log('  EXTENSIONLESS relative imports:', findings.length);
console.log('');

if (!findings.length) {
  console.log('  PASS - every relative import carries a file extension.');
  process.exit(0);
}

const byFile = new Map();
for (const f of findings) {
  if (!byFile.has(f.file)) byFile.set(f.file, []);
  byFile.get(f.file).push(f);
}
for (const [file, list] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  ${file}  (${list.length})`);
  for (const l of list.slice(0, 6)) console.log(`      line ${l.line}: '${l.spec}'`);
  if (list.length > 6) console.log(`      ...and ${list.length - 6} more`);
}
console.log(`\n  FAIL - ${findings.length} extensionless import(s). Under ESM these throw ERR_MODULE_NOT_FOUND.`);
process.exit(1);