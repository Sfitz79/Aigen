// Throwaway test: the feed replacement plan must keep the FiveTech date in the
// filename (PcBuilder reads as_of from it) and must leave exactly one match.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planFeedTarget } from '../src/lib/priceFeedAutomation.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-plan-'));
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
}
const touch = (name) => fs.writeFileSync(path.join(dir, name), 'PK\x03\x04 placeholder');

touch('New Fivetech Price List 24-Nov-2026.xlsx');
touch('New Fivetech Price List 17-Nov-2026.xlsx.superseded-1700000000000');

// 1. A real incoming workbook keeps its own date and supersedes the old copy.
let plan = planFeedTarget({ folder: dir, supplier: 'fivetech', candidateFilename: 'New Fivetech Price List 01-Dec-2026.xlsx' });
check('fivetech target keeps incoming date', path.basename(plan.target) === 'New Fivetech Price List 01-Dec-2026.xlsx', path.basename(plan.target));
check('fivetech supersedes the 24-Nov copy', plan.superseded.some((f) => f.startsWith('New Fivetech Price List 24-Nov-2026.xlsx.superseded-')), plan.superseded.join(','));
check('already-superseded copies are ignored', !plan.superseded.some((f) => f.includes('17-Nov')), plan.superseded.join(','));
touch('New Fivetech Price List 01-Dec-2026.xlsx');

// 2. Re-planning the same feed must not move its own target aside.
plan = planFeedTarget({ folder: dir, supplier: 'fivetech', candidateFilename: 'New Fivetech Price List 01-Dec-2026.xlsx' });
check('re-plan is idempotent', plan.superseded.length === 0, plan.superseded.join(','));
check('only one fivetech workbook matches the importer glob',
  fs.readdirSync(dir).filter((f) => /^New Fivetech Price List .*\.xlsx$/i.test(f)).length === 1,
  fs.readdirSync(dir).join(','));

// 3. A workbook with no parseable date gets today's dd-Mon-yyyy, never ISO.
plan = planFeedTarget({ folder: dir, supplier: 'fivetech', candidateFilename: 'fivetech price list december.xlsx' });
check('undated fivetech gets dd-Mon-yyyy', /^New Fivetech Price List \d{2}-[A-Za-z]{3}-\d{4}\.xlsx$/.test(path.basename(plan.target)), path.basename(plan.target));

// 4. CSV feeds land on the exact case-sensitive names the importer globs.
touch('B2B_FTP_Price3_new.csv');
plan = planFeedTarget({ folder: dir, supplier: 'caseking', candidateFilename: 'B2B_FTP_Price3_new.csv' });
check('caseking target is the exact lowercase name', path.basename(plan.target) === 'b2b_ftp_price3_new.csv', path.basename(plan.target));

plan = planFeedTarget({ folder: dir, supplier: 'westcoast', candidateFilename: 'pct700stock.csv' });
check('westcoast target is PCT700STOCK.csv', path.basename(plan.target) === 'PCT700STOCK.csv', path.basename(plan.target));

// 5. Unknown supplier is a loud error, not a silent no-op.
let threw = false;
try { planFeedTarget({ folder: dir, supplier: 'amazon', candidateFilename: 'amazon_prices.csv' }); } catch { threw = true; }
check('unknown supplier throws', threw, '');

fs.rmSync(dir, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  [' + r.detail + ']' : ''}`);
console.log(failed.length ? `\n${failed.length} FAILED` : '\nALL PASSED');
process.exit(failed.length ? 1 : 0);
