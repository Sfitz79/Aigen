#!/usr/bin/env node
/*
 * Find import statements that ended up INSIDE a block comment.
 *
 * The path codemod inserted `import { dataFile } from './config.js'` after the
 * first line matching /^import .* from '\.\/.*';$/m. In a few files the only
 * such line was inside a /** ... *\/ banner comment, so the real import was
 * written into the comment and never took effect. mail.js is one: CONFIG and
 * dataFile are referenced throughout it and were never actually imported, so
 * every use is a ReferenceError.
 *
 * This is silent: the module still parses and still imports cleanly, it just
 * has two undeclared identifiers. Only a reference to one of them throws, and
 * only at call time.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const offenders = [];

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(js|jsx|ts|tsx)$/.test(e.name)) {
      const src = fs.readFileSync(full, 'utf8');
      // Walk block comments and look for import statements inside them.
      const re = /\/\*[\s\S]*?\*\//g;
      let m;
      while ((m = re.exec(src))) {
        const block = m[0];
        if (/^\s*import\s[\s\S]*?from\s+['"][^'"]+['"];?\s*$/m.test(block)) {
          const line = src.slice(0, m.index).split('\n').length;
          const inner = block.split('\n').filter((l) => /^\s*import\s.*from\s+['"]/.test(l)).join(' | ').trim();
          offenders.push({ rel: path.relative(ROOT, full).split(path.sep).join('/'), line, inner: inner.slice(0, 120) });
        }
      }
    }
  }
}

walk(path.join(ROOT, 'src'));

console.log(`imports trapped inside a block comment: ${offenders.length}`);
for (const o of offenders) console.log(`  ${o.rel}:${o.line}\n      ${o.inner}`);
process.exit(offenders.length ? 1 : 0);
