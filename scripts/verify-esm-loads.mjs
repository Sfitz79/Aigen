/**
 * Loads every module in src/ under the declared ESM mode.
 *
 * The scanner proves the IMPORTS are well-formed; this proves the modules actually
 * EXECUTE. A missing export or a circular-init failure only shows up when a file is
 * really evaluated, and that is what threw ERR_MODULE_NOT_FOUND in production.
 *
 * Usage: node scripts/verify-esm-loads.mjs
 */
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve('src');

function walk(d, o = []) {
  for (const n of readdirSync(d)) {
    if (n === 'node_modules' || n.startsWith('.')) continue;
    const p = join(d, n);
    let s; try { s = statSync(p); } catch { continue; }
    if (s.isDirectory()) walk(p, o);
    else if (/\.(js|mjs)$/.test(n) && !n.endsWith('.test.js')) o.push(p);
  }
  return o;
}

const files = walk(ROOT);
const failed = [];
let ok = 0;

// Route files export HTTP handlers and touch process state on import; those are not
// safe to evaluate standalone. They are still import-checked by the scanner.
const isRoute = (f) => f.includes(`${join('app', 'api')}`);

// CLI entry points parse argv and call process.exit on load (e.g. run_social.js
// demands --topic). Importing them here would kill the verifier, and they are not
// library modules, so they are excluded and reported separately.
const isCli = (f) => /process\.argv/.test(readFileSync(f, 'utf8')) && /process\.exit/.test(readFileSync(f, 'utf8'));
const cli = files.filter(isCli);

for (const f of files) {
  if (isRoute(f)) continue;
  if (isCli(f)) continue;
  try {
    await import(pathToFileURL(f).href);
    ok++;
  } catch (e) {
    failed.push([f, e]);
  }
}

console.log('=== ESM LOAD VERIFICATION ===\n');
console.log('  lib modules imported cleanly:', ok);
console.log('  route files skipped          :', files.filter(isRoute).length);
console.log('  CLI entry points skipped     :', cli.length, cli.map((f) => relative(ROOT, f)).join(', '));
console.log('  FAILED                       :', failed.length);
console.log('');

for (const [f, e] of failed.slice(0, 15)) {
  console.log(`  FAIL ${relative(ROOT, f)}`);
  console.log(`       ${String(e.message).split('\n')[0].slice(0, 120)}`);
}

console.log(failed.length ? `\n  FAIL - ${failed.length} module(s) will not load.` : '\n  PASS - every library module loads under declared ESM.');
process.exit(failed.length ? 1 : 0);