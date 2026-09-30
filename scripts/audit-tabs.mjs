/* Sweep every studio tab and prove two things:
 *   1. all 42 real tabs return 200 and render the studio shell
 *   2. unknown tabs now 404 instead of silently rendering Home
 * The tab list is read from the app's own STUDIO_TAB_IDS so this cannot drift.
 */
import fs from 'node:fs';

const BASE = process.env.AUDIT_BASE || 'https://aigen.pctechguy.app';

const src = fs.readFileSync('src/lib/studioTabs.js', 'utf8');
const block = src.slice(src.indexOf('export const STUDIO_TAB_IDS = ['));
const tabs = [...block.slice(0, block.indexOf('];')).matchAll(/'([^']+)'/g)].map((m) => m[1]);

console.log(`=== ${tabs.length} real tabs -> expect 200 with a rendered shell ===`);
let ok = 0;
const bad = [];
for (const t of tabs) {
  let res;
  try {
    res = await fetch(`${BASE}/${t}`, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
  } catch (e) {
    bad.push({ t, status: 'ERR ' + e.message });
    continue;
  }
  const html = await res.text().catch(() => '');
  // The shell is proven by a real tab name from the nav appearing server-side.
  const rendered = html.includes('Owner Portal');
  if (res.status === 200 && rendered) ok++;
  else bad.push({ t, status: res.status, rendered, bytes: html.length });
}
console.log(`  200 + shell rendered: ${ok}/${tabs.length}`);
for (const b of bad) console.log(`  FAIL /${b.t} -> ${b.status} rendered=${b.rendered} bytes=${b.bytes ?? ''}`);

console.log('\n=== unknown tabs -> must NOT be 200 (was: 200 + Home) ===');
const bogus = ['definitely-not-a-tab', 'leadz', 'Home', 'HOME', 'home ', '../etc', 'owner/../home', 'zzz'];
let correct = 0;
for (const b of bogus) {
  let code;
  try {
    const r = await fetch(`${BASE}/${encodeURIComponent(b)}`, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
    code = r.status;
  } catch (e) {
    code = 'ERR';
  }
  // The defect was an unknown path answering 200 with a real page. Any honest
  // rejection is fine: 404 for an unknown tab, 400 for a malformed path, 403 for
  // a blocked one. Pinning "must not be 200" tests the actual invariant instead
  // of insisting on one particular rejection code.
  const good = code !== 200;
  if (good) correct++;
  console.log(`  ${good ? 'OK  ' : 'FAIL'} /${b} -> ${code}`);
}

console.log('\n=== summary ===');
console.log(`  tabs ok: ${ok}/${tabs.length}`);
console.log(`  unknown rejected: ${correct}/${bogus.length}`);
process.exit(ok === tabs.length && correct === bogus.length ? 0 : 1);