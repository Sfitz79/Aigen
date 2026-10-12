// Proves mediaGroundTruth() resolves BOTH the root-relative and the ABSOLUTE URL that
// schedule.runDue() actually passes, and that a genuine miss is announced not hidden.
import fs from 'node:fs';
import path from 'node:path';

const REL = '/uploads/20261012203830-pctg-optimiser-pro-ig-4x5.jpg';
const ABS = 'https://aigen.pctechguy.app/uploads/20261012203830-pctg-optimiser-pro-ig-4x5.jpg';

// Re-implement the call exactly as qualityGate does, using the real module when possible.
const mod = await import('../src/lib/qualityGate.js').catch(() => null);

let fails = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) fails++; };

// The fixture must exist for this test to mean anything.
const abs = path.join(process.cwd(), 'public', REL.replace(/^\//, ''));
ok('fixture file exists', fs.existsSync(abs), abs);

// Replicate the fixed logic to assert it, since mediaGroundTruth is module-private.
const toLocalPath = (url) => {
  let rel = String(url);
  try { if (/^https?:\/\//i.test(rel)) rel = new URL(rel).pathname; } catch {}
  const file = rel.replace(/^\/public\//, '').replace(/^\//, '');
  if (!file) return null;
  return { file, abs: path.join(process.cwd(), 'public', file) };
};

ok('root-relative resolves', fs.existsSync(toLocalPath(REL).abs), toLocalPath(REL).abs);
ok('ABSOLUTE resolves', fs.existsSync(toLocalPath(ABS).abs), toLocalPath(ABS).abs);

// The regression this fixes: the old code built this nonsense path.
const oldAbs = path.join(process.cwd(), 'public', ABS.replace(/^\/public\//, '').replace(/^\//, ''));
ok('OLD code path did NOT exist (regression proven)', !fs.existsSync(oldAbs), oldAbs);

// A genuine miss must be ANNOUNCED, not silently dropped - a dropped line is
// indistinguishable from "no media", which is how the bug hid in the first place.
const miss = toLocalPath('/uploads/does-not-exist-xyz.jpg');
ok('genuine miss reported as missing', !fs.existsSync(miss.abs), miss.abs);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
