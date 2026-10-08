/**
 * CHECKS THAT EVERY CHUNK THE SERVER REFERENCES ACTUALLY EXISTS.
 *
 * The Boss hit "Loading chunk 5484 failed" on /automation. Before theorising, this
 * compares, for a real authenticated page, the chunk URLs in the HTML the server
 * returns against the files the server can actually serve. A reference with no file
 * behind it is the exact condition behind that error, and it is measurable.
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const ROUTES = ['/home', '/automation', '/workforce', '/owner'];

function readPassword() {
  const fromEnv = process.env.AIGEN_PASSWORD || process.env.STUDIO_PASSWORD;
  if (fromEnv) return fromEnv;
  const f = path.join(process.cwd(), '.env.local');
  if (fs.existsSync(f)) {
    const line = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((l) => /^\s*AUTH_PASSWORD\s*=/.test(l));
    if (line) return line.replace(/^\s*AUTH_PASSWORD\s*=\s*/, '').trim().replace(/^["']|["']$/g, '');
  }
  return null;
}

const password = readPassword();
if (!password) { console.error('No AUTH_PASSWORD available.'); process.exit(2); }

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ password }),
});
const cookie = (login.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
if (!cookie) { console.error(`Login failed (${login.status}).`); process.exit(2); }

let broken = 0;
for (const route of ROUTES) {
  const res = await fetch(`${BASE}${route}`, { headers: { cookie }, redirect: 'manual' });
  const html = await res.text();
  const refs = [...new Set([...html.matchAll(/\/_next\/static\/[A-Za-z0-9_\-./]+\.(?:js|css)/g)].map((m) => m[0]))];
  const missing = [];
  for (const ref of refs) {
    const r = await fetch(`${BASE}${ref}`, { headers: { cookie } });
    if (r.status !== 200) missing.push(`${ref} -> ${r.status}`);
  }
  console.log(`${route.padEnd(12)} HTTP ${res.status}  ${refs.length} asset ref(s)  ${missing.length} broken`);
  for (const m of missing) { console.log(`    ${m}`); broken += 1; }
}

console.log(`\n${broken === 0 ? 'No broken asset references.' : `${broken} broken asset reference(s).`}\n`);
process.exit(broken === 0 ? 0 : 1);
