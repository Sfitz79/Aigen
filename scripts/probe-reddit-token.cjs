const fs = require('node:fs');
const path = require('node:path');

const dir = '/app/.local';
console.log('=== LOCAL STORE FILES (token-ish) ===');
let files = [];
try { files = fs.readdirSync(dir); } catch (e) { console.log('  cannot read ' + dir + ': ' + e.message); process.exit(0); }

const hits = files.filter((f) => /token|social|auth|blob|store/i.test(f));
if (!hits.length) console.log('  (none)');
for (const f of hits) {
  let size = 0;
  try { size = fs.statSync(path.join(dir, f)).size; } catch {}
  console.log('  ' + f.padEnd(30) + size + ' bytes');
}

// Look for a reddit access token anywhere in the local store, and report ONLY presence.
console.log('\n=== IS A REDDIT ACCESS TOKEN STORED ANYWHERE? ===');
let found = false;
for (const f of files) {
  let txt = '';
  try { txt = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
  if (!/reddit/i.test(txt)) continue;
  const hasToken = /"access_token"\s*:\s*"[^"]{10,}"/.test(txt) || /REDDIT_ACCESS_TOKEN/.test(txt);
  if (hasToken) { console.log('  FOUND in ' + f); found = true; }
}
if (!found) console.log('  NO stored reddit access token. Password grant is the only route, and it is refused.');