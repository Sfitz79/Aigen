#!/usr/bin/env node
/*
 * Static audit for the "silent failure" family of defects.
 *
 * The R&D scout bug was three stacked silences: a write to a read-only path, a
 * bare `catch {}` that ate the EROFS, and a reader pointing at a third path.
 * Nothing threw, nothing was logged, and the UI said "done". This finds the
 * remaining instances of that pattern rather than waiting to be told about them.
 *
 * Severity is about CONSEQUENCE, not about syntax:
 *   HIGH  a swallowed failure on a WRITE, or on a read whose result is shown to
 *         a human as if it were real data.
 *   MED   a swallowed failure on a network/provider call, i.e. a fallback that
 *         silently changes the quality of a result.
 *   LOW   a swallowed parse/read of an optional or cosmetic input.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const stripComments = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
    .join('\n');

const findings = [];
let scanned = 0;

function walk(dir, cb) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git', '.local', 'public'].includes(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, cb);
    else if (/\.(js|jsx|ts|tsx)$/.test(e.name)) cb(full);
  }
}

// --- 1. bare `catch {}` and `catch (e) {}` with an EMPTY body ----------------
const emptyCatch = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
const silentCatch = /catch\s*(?:\(([a-zA-Z_$][\w$]*)\))?\s*\{\s*(?:\/\/[^\n]*\s*)?\}/g;

for (const dir of ['src']) {
  const base = path.join(ROOT, dir);
  if (!fs.existsSync(base)) continue;
  walk(base, (full) => {
    scanned++;
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    const src = stripComments(fs.readFileSync(full, 'utf8'));
    const lines = src.split('\n');

    for (const m of src.matchAll(emptyCatch)) {
      const upto = src.slice(0, m.index);
      const line = upto.split('\n').length;
      // What is the guarded statement? Classify by what precedes the catch.
      const before = upto.slice(Math.max(0, m.index - 400));
      let kind = 'unknown';
      if (/writeFileSync|mkdirSync|renameSync|unlinkSync|rmSync|appendFileSync|copyFileSync/.test(before)) kind = 'WRITE';
      else if (/await\s+(fetch|generateText|streamText|webSearch|webfetch)|await\s+\w+\(/.test(before)) kind = 'NETWORK/await';
      else if (/readFileSync|readJson|readState|JSON\.parse/.test(before)) kind = 'READ';
      else if (/existsSync/.test(before)) kind = 'EXISTS';
      const sev = kind === 'WRITE' ? 'HIGH' : kind === 'NETWORK/await' ? 'MED' : kind === 'EXISTS' ? 'LOW' : 'MED';
      findings.push({ sev, kind, rel, line, why: 'empty catch body - failure is invisible' });
      void lines;
    }
  });
}

// --- 2. writes targeting a path that is read-only on Vercel ------------------
const READ_ONLY_DIRS = [
  { re: /writeFileSync\(\s*path\.join\(process\.cwd\(\),\s*'public'/g, what: 'public/ (served by @vercel/static, read-only)' },
  { re: /writeFileSync\(\s*path\.join\(process\.cwd\(\),\s*'docs'/g, what: 'docs/ (bundled, read-only)' },
  { re: /writeFileSync\(\s*path\.join\(process\.cwd\(\)/g, what: 'process.cwd() = /var/task (read-only)' },
  { re: /mkdirSync\(\s*path\.join\(process\.cwd\(\),\s*'public'/g, what: 'public/ (read-only)' },
  { re: /mkdirSync\(\s*path\.join\(process\.cwd\(\),\s*'docs'/g, what: 'docs/ (read-only)' },
  { re: /mkdirSync\(\s*path\.join\(process\.cwd\(\),\s*'\.local'/g, what: '.local (vercelignored, does not exist)' },
];
for (const dir of ['src']) {
  const base = path.join(ROOT, dir);
  if (!fs.existsSync(base)) continue;
  walk(base, (full) => {
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    const src = stripComments(fs.readFileSync(full, 'utf8'));
    for (const { re, what } of READ_ONLY_DIRS) {
      for (const m of src.matchAll(re)) {
        findings.push({
          sev: 'HIGH',
          kind: 'READ-ONLY WRITE',
          rel,
          line: src.slice(0, m.index).split('\n').length,
          why: `writes into ${what}`,
        });
      }
    }
  });
}

// --- 3. module-scope mkdir in a bundled dir (crashes the import chain) -------
walk(path.join(ROOT, 'src'), (full) => {
  const rel = path.relative(ROOT, full).split(path.sep).join('/');
  const src = stripComments(fs.readFileSync(full, 'utf8'));
  // a top-level mkdirSync (column 0 indentation) targeting public/ or docs/
  for (const m of src.matchAll(/^mkdirSync\([^)]*'(public|docs|\.local)'/gm)) {
    findings.push({
      sev: 'HIGH',
      kind: 'IMPORT-TIME FS',
      rel,
      line: src.slice(0, m.index).split('\n').length,
      why: `module-scope mkdirSync into ${m[1]}/ - throws on a read-only FS and takes the whole import chain with it`,
    });
  }
});

// --- 4. bare `catch (e) {}` in an async route handler (a 500 becomes a 200) --
walk(path.join(ROOT, 'src', 'app'), (full) => {
  const rel = path.relative(ROOT, full).split(path.sep).join('/');
  const src = stripComments(fs.readFileSync(full, 'utf8'));
  for (const m of src.matchAll(silentCatch)) {
    const line = src.slice(0, m.index).split('\n').length;
    findings.push({
      sev: 'MED',
      kind: 'SWALLOWED',
      rel,
      line,
      why: `catch (${m[1] || 'e'}) {} - the error is discarded entirely`,
    });
  }
});

// --- report -----------------------------------------------------------------
const order = { HIGH: 0, MED: 1, LOW: 2 };
const counts = findings.reduce((a, f) => ((a[f.sev] = (a[f.sev] || 0) + 1), a), {});
console.log(`scanned ${scanned} source files`);
console.log(`HIGH ${counts.HIGH || 0} · MED ${counts.MED || 0} · LOW ${counts.LOW || 0}\n`);

for (const sev of ['HIGH', 'MED', 'LOW']) {
  const list = findings.filter((f) => f.sev === sev).sort((a, b) => a.rel.localeCompare(b.rel) || a.line - b.line);
  if (!list.length) continue;
  console.log(`--- ${sev} (${list.length}) ---`);
  for (const f of list) console.log(`  ${f.rel}:${f.line}  [${f.kind}] ${f.why}`);
  console.log('');
}
