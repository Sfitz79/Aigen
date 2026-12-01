// Find (and optionally repair) UTF-8-as-cp1252 double-encoding, "mojibake",
// in source text. THIS FILE IS PURE ASCII ON PURPOSE: an earlier version of this
// script was itself damaged while being written, which is a poor look for the
// thing that repairs encoding damage. Every non-ASCII character is written as a
// \u escape.
//
// Symptom: an intended U+2019 (right single quote) arrives as a run of Latin-1
// characters and renders as "IA?Am".
// Cause: a PowerShell Set-Content / Out-File round trip re-encoded UTF-8 bytes as
// Windows-1252, in some files twice over.
//
// Usage:  node scripts/repair-mojibake.mjs            # report only (safe)
//         node scripts/repair-mojibake.mjs --write    # repair, then review the diff
//
// ---------------------------------------------------------------------------
// THE DETECTOR IS THE WHOLE PROBLEM, so it is deliberately narrow.
//
// A first attempt flagged any run of two-or-more non-ASCII characters and wanted
// to rewrite a legitimate U+2026 (ellipsis) as "&", U+2122 (trademark) as '"' and
// "oe-ligature" as "S". Running that with --write would have silently corrupted
// real copy across dozens of files. It was never run with --write.
//
// Real copy in this project is ASCII plus a small set of genuine characters:
// U+2026 ellipsis, U+00A3 pound, U+00AE registered, U+2122 trademark, U+2019 /
// U+201C curly quotes, U+2013 / U+2014 dashes, U+00E9 e-acute. None of those is a
// lead byte.
//
// Genuine double-encoding always carries U+00C2 (A-circumflex), U+00C3 (A-tilde)
// or U+00E2 (a-circumflex) as a LEAD: those are the top halves of two-byte UTF-8
// sequences misread as Windows-1252. Requiring a lead byte cleanly separates
// damage from ordinary text.

import { readFileSync, writeFileSync } from 'fs';
import { execSync } from 'child_process';

const WRITE = process.argv.includes('--write');
const ROOT = 'C:/Users/simon/OneDrive/PCTECHGUY/aigen';

const LEAD = /[\u00C2\u00C3\u00E2]/;
const RUN = /[^\x00-\x7F]+/g;

// Windows-1252 differs from ISO-8859-1 ("latin1") across 0x80-0x9F, and that is
// exactly where the interesting characters live: the euro, trademark, ligatures,
// curly quotes and dashes. Node has no cp1252 codec, and Buffer latin1 maps that
// range to control characters instead, which is why an earlier version of this
// script silently skipped src/components/studio/panels/SocialPanel.js - the file
// with the worst damage in the repo.
const CP1252_HIGH = {
  0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
  0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
  0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
  0x017E: 0x9E, 0x0178: 0x9F,
};

// String -> bytes as cp1252 would have produced them. Returns null if any
// character has no cp1252 encoding, which means the guess is unsafe.
function toCp1252Bytes(s) {
  const out = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp <= 0xFF) { out.push(cp); continue; }
    if (CP1252_HIGH[cp] !== undefined) { out.push(CP1252_HIGH[cp]); continue; }
    return null;
  }
  return Buffer.from(out);
}

// Undo layers of cp1252 mis-decoding, stopping the moment no lead byte remains.
//
// Stopping matters. An earlier version looped a fixed four times, so a run that
// needed ONE pass got mangled again: U+2026 came back as "&". A second pass over
// already-clean text is always a regression, never a repair.
function undoLayers(run) {
  let s = run;
  for (let i = 0; i < 4; i++) {
    if (!LEAD.test(s)) break;
    const bytes = toCp1252Bytes(s);
    if (!bytes) return null;
    const next = bytes.toString('utf8');
    if (next === s) break;
    if (next.includes('\uFFFD')) return null;
    s = next;
  }
  return s;
}

function cps(s) {
  return [...s].map(c => 'U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ');
}

const files = execSync('git ls-files', { cwd: ROOT, env: { ...process.env } })
  .toString().split('\n').filter(f => /\.(js|mjs|jsx|ts|tsx|json|md|ps1|css|yml)$/.test(f));

let totalRuns = 0;
const report = [];

for (const rel of files) {
  const abs = `${ROOT}/${rel}`;
  let text;
  try { text = readFileSync(abs, 'utf8'); } catch { continue; }

  const hits = [];
  RUN.lastIndex = 0;
  let m;
  while ((m = RUN.exec(text)) !== null) {
    const run = m[0];
    if (!LEAD.test(run)) continue;
    const fixed = undoLayers(run);
    // Accept only if the repair is safe, complete, and actually changed something.
    // undoLayers returns null when the run contains a character with no cp1252
    // encoding, i.e. when the guess cannot be trusted at all.
    if (fixed === null || fixed === undefined) continue;
    if (LEAD.test(fixed) || fixed === run) continue;
    hits.push({
      line: text.slice(0, m.index).split('\n').length,
      run,
      fixed,
    });
  }

  if (!hits.length) continue;
  totalRuns += hits.length;
  report.push({ rel, hits });

  if (WRITE) {
    let out = text;
    // Longest run first, so overlapping matches cannot clobber each other.
    for (const h of [...hits].sort((a, b) => b.run.length - a.run.length)) {
      out = out.split(h.run).join(h.fixed);
    }
    writeFileSync(abs, out, 'utf8');
  }
}

console.log(`${WRITE ? 'REPAIRED' : 'FOUND'} ${totalRuns} damaged run(s) in ${report.length} file(s)\n`);
for (const f of report) {
  console.log(`${f.rel}  (${f.hits.length})`);
  const seen = new Set();
  for (const h of f.hits) {
    if (seen.has(h.run)) continue;
    seen.add(h.run);
    const show = s => JSON.stringify(s).slice(0, 78);
    console.log(`   L${h.line}`);
    console.log(`     bad : ${show(h.run)}`);
    console.log(`     good: ${show(h.fixed)}`);
    console.log(`     cp  : ${cps(h.fixed)}`);
  }
}
if (!totalRuns) console.log('(no double-encoded runs found - nothing to do)');
