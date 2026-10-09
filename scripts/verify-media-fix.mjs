/**
 * Proves the two media bugs are actually fixed, against the LIVE server.
 *
 * 1. resolveGeneratedFile/absolutizeMedia must recognise /uploads/ (not just /generated/)
 * 2. a file uploaded AFTER the server started must be served (was 404 = placeholder)
 */
import { resolveGeneratedFile, absolutizeMedia } from '../src/lib/mediaUrl.js';

const BASE = process.env.BASE || 'http://localhost:3000';
let fail = 0;
const check = (label, ok, detail = '') => {
  if (!ok) fail++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '   ' + detail : ''}`);
};

console.log('=== 1. RESOLVER RECOGNISES /uploads/ ===\n');
const upload = '/uploads/1791551692214-Designer__3_.jpeg';
check('resolveGeneratedFile(upload)', resolveGeneratedFile(upload) !== null,
  `got ${JSON.stringify(resolveGeneratedFile(upload))}`);
check('resolveGeneratedFile(generated)', resolveGeneratedFile('/generated/advert-03217843651c-music.wav') !== null);
check('absolutizeMedia(upload) is absolute', absolutizeMedia(upload).startsWith('http'),
  absolutizeMedia(upload).slice(0, 58));
check('absolutizeMedia(generated) is absolute', absolutizeMedia('/generated/advert-03217843651c-music.wav').startsWith('http'));

console.log('\n=== 2. REJECT BAD / NONEXISTENT PATHS (still must fail closed) ===\n');
for (const bad of ['/uploads/../../etc/passwd', '/uploads/', '/uploads/nope.jpeg', '/etc/passwd']) {
  check(`rejects ${bad}`, resolveGeneratedFile(bad) === null && absolutizeMedia(bad) === '');
}

console.log('\n=== 3. SERVED OVER HTTP (the placeholder cause) ===\n');
for (const u of ['/uploads/1791551692214-Designer__3_.jpeg', '/uploads/1786967866776-Copilot_20260602_171302.png', '/generated/advert-03217843651c-music.wav']) {
  const r = await fetch(BASE + u);
  const type = r.headers.get('content-type') || '';
  check(`GET ${u.slice(0, 46)}`, r.status === 200 && r.status !== 404, `HTTP ${r.status} ${type}`);
}

console.log('\n=== 4. PATH TRAVERSAL IS BLOCKED OVER HTTP ===\n');
const trav = await fetch(BASE + '/uploads/..%2F..%2F..%2Fetc%2Fpasswd');
check('encoded traversal refused', trav.status === 404 || trav.status === 403, `HTTP ${trav.status}`);

console.log(fail === 0 ? '\n  ALL GREEN - uploads resolve, serve, and bad paths still fail closed.' : `\n  ${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);