/**
 * Rewrites extensionless relative imports to their resolved filenames.
 * Consumes the plan produced by plan-esm-fix.cjs, which proved every specifier
 * resolves first. Line-number based so it only touches the exact import statements
 * identified, never unrelated text.
 */
const { readFileSync, writeFileSync } = require('node:fs');

const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const dry = process.argv.includes('--dry-run');

const byFile = new Map();
for (const p of plan) {
  if (!byFile.has(p.file)) byFile.set(p.file, []);
  byFile.get(p.file).push(p);
}

let changedFiles = 0, changedImports = 0;

for (const [file, items] of byFile) {
  const lines = readFileSync(file, 'utf8').split('\n');
  let touched = 0;
  for (const it of items) {
    const idx = it.line - 1;
    const line = lines[idx];
    if (line === undefined) continue;
    // Only replace the quoted specifier itself, and only if it is still the original.
    const needle = `'${it.from}'`;
    const needle2 = `"${it.from}"`;
    if (line.includes(needle)) {
      lines[idx] = line.replace(needle, `'${it.to}'`); touched++;
    } else if (line.includes(needle2)) {
      lines[idx] = line.replace(needle2, `"${it.to}"`); touched++;
    } else {
      console.log(`  WARN ${file}:${it.line} no longer matches '${it.from}' - skipped`);
    }
  }
  if (touched) {
    changedFiles++;
    changedImports += touched;
    if (!dry) writeFileSync(file, lines.join('\n'));
  }
}

console.log(dry ? '\n(DRY RUN)' : '\n=== APPLIED ===');
console.log('  files changed   :', changedFiles);
console.log('  imports rewritten:', changedImports);