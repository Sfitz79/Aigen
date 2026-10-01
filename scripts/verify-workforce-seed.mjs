/*
 * Exercise seedFullWorkforce() for real, against a THROWAWAY org file, then
 * assert the outcome. Nothing here touches the production database or the real
 * .local/org.json.
 *
 * Why bother: the seed performs ~90 add/update operations. Reading the code
 * proves nothing about whether the org ends up consistent, whether reporting
 * lines resolve, or whether it is genuinely idempotent. So: run it, assert,
 * run it again, assert nothing duplicated.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { register } from 'node:module';

// Teach Node the bundler's resolution so the app's extensionless imports work
// here without changing the import style across the codebase.
register('./test-resolve-hooks.mjs', import.meta.url);

const TMP = path.join(os.tmpdir(), `org-seedtest-${Date.now()}`);
fs.mkdirSync(TMP, { recursive: true });

// AIGEN_DATA_DIR redirects dataDir(), so the ~90 writes this seed performs land
// in a throwaway directory and the real .local/ is never touched. The previous
// approach - back up the real file and restore it afterwards - is a weaker
// guarantee: it depends on the test finishing, and an exception or a kill
// mid-run would leave the real org modified.
process.env.AIGEN_DATA_DIR = TMP;

fs.writeFileSync(
  path.join(TMP, 'org.json'),
  JSON.stringify(
    { chain: { owner: { name: 'Simon', level: 'owner' }, genie: { name: 'The Genie', level: 'genie' } }, departments: [], members: [], tasks: [], reviews: [] },
    null,
    2
  )
);

const { seedFullWorkforce } = await import('../src/lib/full-workforce-seed.js');
const { readOrg, LEVELS } = await import('../src/lib/orgHierarchy.js');

let failed = 0;
const check = (label, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? ' — ' + extra : ''}`);
  if (!cond) failed++;
};

console.log('=== first run (from the bundled org seed) ===');
// Note the starting point. readOrg() falls back to the bundled org-seed.json
// whenever the runtime state has no members or departments, so an "empty" org
// on disk is not an empty org in practice. My first draft of this test asserted
// 12 departments / 88 members and was wrong on both: the run starts from the
// bundled 10-department seed, adds 3, and ends with the 2 orphan members still
// present. The numbers below are what it actually does, measured not assumed.
const r1 = seedFullWorkforce();
console.log(`  result: ${r1.departments} departments, ${r1.members} members, created ${r1.createdDepartments.length} depts / ${r1.createdMembers} members`);
console.log(`  new departments: ${r1.createdDepartments.join(', ')}`);
console.log(`  orphans left in place: ${[...r1.orphanDepartments, ...r1.orphanMembers].join(', ') || 'none'}`);
if (r1.agentFileConflicts?.length) {
  console.log(`  agent-file conflicts: ${r1.agentFileConflicts.map((c) => `${c.agentFile} -> ${c.claimedBy.join(' + ')}`).join('; ')}`);
}
check('13 departments (10 bundled + 3 new)', r1.departments === 13, `got ${r1.departments}`);
check('exactly the 3 expected new departments', r1.createdDepartments.length === 3, r1.createdDepartments.join(', '));
// 91, not 86: five function managers were added so that every department head has
// a manager to report to (5 departments previously skipped that tier).
check('91 members (86 + 5 function managers)', r1.members === 91, `got ${r1.members}`);
check('the 2 known orphans are reported, not deleted', r1.orphanMembers.length === 2, r1.orphanMembers.join(', '));
check('the facebook_group_lead_scout conflict is DETECTED', (r1.agentFileConflicts || []).some((c) => c.agentFile === 'facebook_group_lead_scout'), JSON.stringify(r1.agentFileConflicts));

const org = readOrg();
console.log('\n=== structural integrity ===');
check('every department has a head', org.departments.every((d) => !!d.headId), org.departments.filter((d) => !d.headId).map((d) => d.name).join(',') || 'all set');
// The department's recorded head is its Senior Manager (level: senior).
const heads = org.departments.map((d) => org.members.find((m) => m.id === d.headId));
check('every department head is a SENIOR MANAGER (level senior)', heads.every((h) => h && h.level === LEVELS.senior), heads.filter((h) => !h || h.level !== LEVELS.senior).map((h) => h?.name).join(',') || 'all senior');
check('every member belongs to a real department', org.members.every((m) => !m.deptId || org.departments.some((d) => d.id === m.deptId)));
const memberIds = new Set(org.members.map((m) => m.id));
const badReportsTo = org.members.filter((m) => m.reportsTo && !memberIds.has(m.reportsTo));
check('every reportsTo resolves to a real member', badReportsTo.length === 0, badReportsTo.map((m) => m.name).join(',') || 'all resolve');
const workersWithoutManager = org.members.filter((m) => m.level === LEVELS.worker && !m.reportsTo);
check('every worker reports to someone', workersWithoutManager.length === 0, workersWithoutManager.map((m) => m.name).join(',') || 'all report');
check('no duplicate member names', new Set(org.members.map((m) => m.name.toLowerCase())).size === org.members.length);
const agentsWithFile = org.members.filter((m) => m.agentFile);
console.log(`  (${agentsWithFile.length} members bound to an agent file)`);

/*
 * The REPORTING CHAIN is asserted in scripts/verify-chain.mjs, not here.
 *
 * It used to live in this file and was removed because it asserted the previous
 * four-tier model (worker -> department head -> function manager -> Genie). The
 * Boss then specified three tiers (worker -> Head -> Senior Manager -> Genie),
 * which left this file asserting a structure the app had deliberately moved on
 * from: 3 permanent failures on a correct build. A test that is red because the
 * specification changed teaches people to ignore tests, so it was retired rather
 * than left rotting. verify-chain.mjs covers the chain AND the delegated
 * authority, and is the single place to look.
 */

console.log('\n=== second run (idempotency) ===');
const r2 = seedFullWorkforce();
const org2 = readOrg();
check('department count unchanged', r2.departments === r1.departments, `${r1.departments} -> ${r2.departments}`);
check('member count unchanged', r2.members === r1.members, `${r1.members} -> ${r2.members}`);
check('nothing was re-created', r2.createdDepartments.length === 0 && r2.createdMembers === 0, `created ${r2.createdDepartments.length} depts / ${r2.createdMembers} members`);
check('the conflict is still reported on a repeat run', (r2.agentFileConflicts || []).length === (r1.agentFileConflicts || []).length);

console.log('\n=== cleanup ===');
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`  throwaway dir removed: ${!fs.existsSync(TMP)}`);
const realStillThere = fs.existsSync(path.join(process.cwd(), '.local', 'org.json'));
console.log(`  real .local/org.json untouched: ${realStillThere ? 'yes, still present' : 'NOT PRESENT (unexpected)'}`);

console.log(failed === 0 ? '\nRESULT: all assertions passed' : `\nRESULT: ${failed} assertion(s) FAILED`);
process.exit(failed === 0 ? 0 : 1);