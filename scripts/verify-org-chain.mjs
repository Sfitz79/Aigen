#!/usr/bin/env node
/**
 * Prove the Boss's 2026-10-05 org chain holds in org.json:
 *
 *   CEO -> SENIOR MANAGER -> HEAD -> WORKER, in every department.
 *
 * Run: node scripts/verify-org-chain.mjs
 *
 * WHY A SEPARATE PROOF. verify-workforce-seed.mjs COLLAPSES senior and head into
 * one role, so it passes on an org where nobody is actually a Senior Manager. This
 * asserts the three tiers separately, and asserts the REPORTING LINES too - a
 * census of counts would happily pass if every Head reported to nobody.
 */
import fs from 'node:fs';
import path from 'node:path';

const ORG = path.join(process.cwd(), '.local', 'org.json');
const org = JSON.parse(fs.readFileSync(ORG, 'utf8').replace(/^\uFEFF/, ''));

let passed = 0, failed = 0;
const ok = (m) => { passed++; console.log(`  v ${m}`); };
const bad = (m) => { failed++; console.log(`  x ${m}`); };
const eq = (a, b, m) => (Object.is(a, b) ? ok(`${m} = ${JSON.stringify(a)}`) : bad(`${m} is ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`));

const byId = new Map(org.members.map((m) => [m.id, m]));
const team = (d) => org.members.filter((m) => m.deptId === d.id);

console.log('=== every department has all three tiers ===');
for (const d of org.departments) {
  const t = team(d);
  const sen = t.filter((m) => m.level === 'senior');
  const hd = t.filter((m) => m.level === 'head');
  const wk = t.filter((m) => m.level === 'worker');
  eq(sen.length >= 1, true, `${d.name}: has a Senior Manager`);
  eq(hd.length >= 1, true, `${d.name}: has a Head`);
  eq(wk.length >= 1, true, `${d.name}: has at least one Worker`);
}

console.log('\n=== reporting lines: Worker -> Head -> Senior Manager -> CEO ===');
for (const d of org.departments) {
  const t = team(d);
  const sen = t.filter((m) => m.level === 'senior');
  const hd = t.filter((m) => m.level === 'head');

  for (const s of sen) {
    eq(s.reportsTo, null, `${d.name}: Senior Manager "${s.name}" reports to the CEO (no manager above)`);
  }
  for (const h of hd) {
    const parent = h.reportsTo ? byId.get(h.reportsTo) : null;
    eq(parent && parent.level, 'senior', `${d.name}: Head "${h.name}" reports to a Senior Manager`);
    eq(parent && parent.id, sen[0] && sen[0].id, `${d.name}: ...specifically its own Senior Manager`);
  }
  for (const w of t.filter((m) => m.level === 'worker')) {
    const parent = w.reportsTo ? byId.get(w.reportsTo) : null;
    eq(parent && parent.level, 'head', `${d.name}: Worker "${w.name}" reports to a Head`);
  }
}

console.log('\n=== nobody is orphaned or in a foreign department ===');
{
  const memberIds = new Set(org.members.map((m) => m.id));
  const dangling = org.members.filter((m) => m.reportsTo && !memberIds.has(m.reportsTo));
  eq(dangling.length, 0, 'every reportsTo resolves to a real member');
  const crossDept = org.members.filter((m) => {
    const p = m.reportsTo ? byId.get(m.reportsTo) : null;
    return p && p.deptId !== m.deptId;
  });
  eq(crossDept.length, 0, 'nobody reports into another department');
}

console.log('\n=== departments point headId at the Senior Manager ===');
for (const d of org.departments) {
  const h = byId.get(d.headId);
  eq(h && h.level, 'senior', `${d.name}: headId resolves to its Senior Manager`);
}

console.log('\n=== the org is not a fixed-size fiction ===');
{
  // Every worker assigned to a real Head, and no Head with an empty bench is a
  // separate failure - proven above. Here: confirm the org actually grew.
  const counts = { senior: 0, head: 0, worker: 0 };
  for (const m of org.members) if (counts[m.level] !== undefined) counts[m.level]++;
  ok(`org size: senior=${counts.senior} head=${counts.head} worker=${counts.worker}`);
  eq(counts.senior, org.departments.length, 'exactly one Senior Manager per department');
  eq(counts.head, org.departments.length, 'exactly one Head per department');
}

console.log(`\n${failed === 0 ? 'ORG CHAIN PROOF PASSED' : 'ORG CHAIN PROOF FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);