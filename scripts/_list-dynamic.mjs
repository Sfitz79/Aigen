import fs from 'node:fs';
import path from 'node:path';

const API_ROOT = path.join(process.cwd(), 'src', 'app', 'api');
const out = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (e.name === 'route.js') out.push(f);
  }
})(API_ROOT);

const rows = [];
for (const f of out) {
  const rel = path.relative(API_ROOT, f).split(path.sep).join('/').replace(/\/route\.js$/, '');
  const url = '/api/' + rel;
  const params = [...url.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
  const src = fs.readFileSync(f, 'utf8');
  const methods = [...new Set([...src.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map((m) => m[1]))];
  rows.push({ url, params, methods, file: rel });
}

const dynamic = rows.filter((r) => r.params.length);
console.log(`total routes: ${rows.length}`);
console.log(`routes with dynamic params: ${dynamic.length}\n`);
for (const r of dynamic) {
  console.log(`  ${r.url}`);
  console.log(`      params: ${r.params.join(', ')}   methods: ${r.methods.join(',') || '(none found)'}`);
}

console.log(`\nPOST-only routes: ${rows.filter((r) => r.methods.length === 1 && r.methods[0] === 'POST').length}`);
console.log(`multi-method routes: ${rows.filter((r) => r.methods.length > 1).length}`);