#!/usr/bin/env node
/**
 * Restructure org.json to the Boss's 2026-10-05 org chart.
 *
 *   CEO (the Genie)  - runs the business, all decisions, ensures every dept works
 *     -> SENIOR MANAGER (one per dept) - sets goals/targets from CEO direction,
 *        may create workers WITHOUT permission, may auto-implement finished work
 *        that passed quality and is inline with policy, reports to CEO
 *        -> HEAD (one per dept function) - assigns worker workload, owns QUALITY
 *           and INTEGRITY checks, reports to the Senior Manager once tasks pass
 *        -> WORKER - does the tasks
 *
 * WHY THIS SCRIPT EXISTS. orgHierarchy.js already defines exactly this model
 * (senior = SENIOR MANAGER reporting to the Genie, head = HEAD reporting to the
 * Senior Manager, worker reporting to their Head). The DATA did not match it:
 *
 *   - No department had a Senior Manager at all.
 *   - The people named "Head of Research", "Brand & Campaigns Director" etc. were
 *     all stored with level 'senior', i.e. occupying the Senior Manager slot
 *     while actually doing a Head's job.
 *   - Four people who are plainly workers (Social Content Manager, Advert
 *     Production Manager, Capital Sourcing Analyst, Client Finance Analyst) were
 *     stored with level 'manager'.
 *   - Six departments had no workers at all.
 *
 * And verify-workforce-seed.mjs had COLLAPSED the two roles to paper over it,
 * asserting that a department's recorded head IS its Senior Manager. This script
 * restores the real three-tier chain; dept.headId continues to point at the Senior
 * Manager so the existing verifier and opsLoop keep working.
 *
 * IDEMPOTENT. Safe to re-run: existing Senior Managers, Heads and Workers are
 * reused, never duplicated. Writes a backup first.
 */
import fs from 'node:fs';
import path from 'node:path';

const ORG = path.join(process.cwd(), '.local', 'org.json');
const LEVELS = { senior: 'senior', head: 'head', worker: 'worker' };

const CEO = 'genie';

// Strip a BOM before parsing. PowerShell 5.1's `Set-Content -Encoding utf8` writes
// one, and an earlier edit to org.json did exactly that - JSON.parse then fails on
// a bare "Unexpected token" with no hint that the file is fine. Other readers in
// this codebase already do .replace(/^\uFEFF/, '') for the same reason.
const org = JSON.parse(fs.readFileSync(ORG, 'utf8').replace(/^\uFEFF/, ''));

// Preserve every field the rest of the app reads off a member.
function newMember({ name, level, deptId, role, focus }) {
  return {
    id: `mem-${Math.random().toString(36).slice(2, 10)}`,
    name,
    level,
    deptId,
    role,
    focus: focus || '',
    reportsTo: null,
    agentFile: '',
    tools: [],
    status: 'active',
    stats: { tasksDone: 0, tasksOpen: 0, rating: null, lastReview: null },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

const SENIOR_TITLES = {
  Marketing: 'Senior Manager, Marketing',
  Sales: 'Senior Manager, Sales',
  Finance: 'Senior Manager, Finance',
  'SEO / AEO': 'Senior Manager, SEO & AEO',
  'Research & Intelligence': 'Senior Manager, Research & Development',
  'Development & Products': 'Senior Manager, Development & Products',
  'Training & Onboarding': 'Senior Manager, Training & Onboarding',
  'Knowledge & Brand Brain': 'Senior Manager, Knowledge & Brand Brain',
  'Support & Social Operations (SSO)': 'Senior Manager, Support & Social Ops',
  'Rapid QA Completion': 'Senior Manager, Rapid QA',
};

// "Head of X", "X Director", "X Lead" were all level 'senior' but were doing a
// HEAD's job. They become heads.
const HEAD_LIKE = /^(Head of\b|.*\bDirector$|.*\bLead$)/i;

const report = [];

for (const dept of org.departments) {
  const team = org.members.filter((m) => m.deptId === dept.id);
  const deptName = dept.name;

  // ---- 1. Senior Manager -------------------------------------------------
  let senior =
    team.find((m) => m.level === LEVELS.senior && m.name.startsWith('Senior Manager')) ||
    null;

  if (!senior) {
    const existingHeadish = team.find((m) => m.level === LEVELS.senior);
    if (existingHeadish && HEAD_LIKE.test(existingHeadish.name)) {
      // PROMOTED: the department head becomes the Senior Manager. A head is the
      // most senior person present, so this preserves institutional knowledge
      // instead of orphaning it under a brand-new name.
      senior = existingHeadish;
      senior.level = LEVELS.senior;
      senior.role = `${deptName} Senior Manager - sets goals from CEO direction, may hire workers without permission, auto-implements quality-passed work, reports to the CEO`;
      senior.reportsTo = null;
      report.push(`${deptName}: promoted "${senior.name}" to Senior Manager`);
    } else {
      senior = newMember({
        name: SENIOR_TITLES[deptName] || `Senior Manager, ${deptName}`,
        level: LEVELS.senior,
        deptId: dept.id,
        role: `${deptName} Senior Manager - sets goals from CEO direction, may hire workers without permission, auto-implements quality-passed work, reports to the CEO`,
      });
      org.members.push(senior);
      report.push(`${deptName}: created Senior Manager "${senior.name}"`);
    }
  }

  // ---- 2. Head -----------------------------------------------------------
  let head =
    team.find((m) => m.level === LEVELS.head) ||
    team.find((m) => m.level === LEVELS.senior && m.id !== senior.id) ||
    null;

  if (!head) {
    const mislabelled = team.find((m) => m.level === LEVELS.manager && m.id !== senior.id);
    if (mislabelled) {
      head = mislabelled;
      report.push(`${deptName}: promoted "${head.name}" from manager to Head`);
    } else {
      head = newMember({
        name: `Head of ${deptName}`,
        level: LEVELS.head,
        deptId: dept.id,
        role: `${deptName} Head - assigns worker workload, owns quality and integrity checks, reports to the Senior Manager when tasks pass quality`,
      });
      org.members.push(head);
      report.push(`${deptName}: created Head "${head.name}"`);
    }
  }
  head.level = LEVELS.head;
  head.reportsTo = senior.id;
  head.role = `${deptName} Head - assigns worker workload, owns quality and integrity checks, reports to the Senior Manager when tasks pass quality`;

  // dept.headId continues to point at the SENIOR MANAGER. verify-workforce-seed.mjs
  // and opsLoop both read it that way, so this is deliberately unchanged.
  dept.headId = senior.id;

  // ---- 3. Workers --------------------------------------------------------
  // Anyone left as 'senior' who is not the Senior Manager, and anyone still
  // labelled 'manager', is actually doing worker work.
  for (const m of org.members.filter((x) => x.deptId === dept.id)) {
    if (m.id === senior.id || m.id === head.id) continue;
    if (m.level !== LEVELS.worker) {
      report.push(`${deptName}: "${m.name}" ${m.level} -> worker`);
      m.level = LEVELS.worker;
    }
    m.reportsTo = head.id;
  }

  // The Boss requires AT LEAST 2 WORKERS per department (2026-10-05). A Head with
  // nobody, or with a single point of failure, is not a functioning department.
  const MIN_WORKERS = 2;
  let workers = org.members.filter((m) => m.deptId === dept.id && m.level === LEVELS.worker);
  for (let i = workers.length; i < MIN_WORKERS; i++) {
    const w = newMember({
      name: workers.length === 0 ? `${deptName} Worker` : `${deptName} Worker ${i + 1}`,
      level: LEVELS.worker,
      deptId: dept.id,
      role: `${deptName} worker - executes tasks assigned by the Head`,
    });
    // reportsTo is set HERE, not by the loop above. That loop runs before this
    // member exists, so a worker created at the end of a department was left with
    // reportsTo:null - an orphan reporting to nobody. verify-org-chain.mjs caught
    // exactly that in five departments on the first run.
    w.reportsTo = head.id;
    org.members.push(w);
    workers.push(w);
    report.push(`${deptName}: created worker "${w.name}" (minimum ${MIN_WORKERS})`);
  }
}

org.updatedAt = new Date().toISOString();

fs.writeFileSync(`${ORG}.bak-${Date.now()}`, JSON.stringify(JSON.parse(fs.readFileSync(ORG, 'utf8').replace(/^\uFEFF/, '')), null, 2));
// Write without a BOM. Node's writeFileSync emits raw UTF-8, so this also undoes
// the BOM PowerShell put there.
fs.writeFileSync(ORG, JSON.stringify(org, null, 2));

console.log('=== changes ===');
for (const line of report) console.log(`  - ${line}`);
console.log(`\n=== census: Senior Manager > Head > Worker, per department ===`);
let ok = true;
for (const d of org.departments) {
  const t = org.members.filter((m) => m.deptId === d.id);
  const sen = t.filter((m) => m.level === LEVELS.senior);
  const hd = t.filter((m) => m.level === LEVELS.head);
  const wk = t.filter((m) => m.level === LEVELS.worker);
  const chainOk = sen.length >= 1 && hd.length >= 1 && wk.length >= 1;
  if (!chainOk) ok = false;
  console.log(
    `  ${chainOk ? 'OK  ' : 'FAIL'} ${d.name.padEnd(36)} senior=${sen.length} head=${hd.length} worker=${wk.length}`
  );
}
console.log(`\n${ok ? 'ORG RESTRUCTURE COMPLETE' : 'ORG RESTRUCTURE INCOMPLETE'}`);
process.exit(ok ? 0 : 1);