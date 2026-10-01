/*
 * Assert the workforce chain and DELEGATED AUTHORITY exactly as specified:
 *
 *   workers -> Head -> Senior Manager -> Genie
 *
 *   Senior Manager: decides WITHOUT Genie approval within company policy,
 *                   sets/distributes goals to Heads, MAY create workers,
 *                   reports results to the Genie.
 *   Head:           formalises the plan, assigns workers, REQUESTS more workers,
 *                   reports results to the Senior Manager.
 *   Worker:         reports to a Head.
 *
 * Plus the deliberate limit: no tier below the Genie may unilaterally spend,
 * contact a customer, publish externally or change a live system.
 *
 * Isolated via AIGEN_DATA_DIR. Real .local/org.json untouched.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { register } from 'node:module';

register('./test-resolve-hooks.mjs', import.meta.url);

const TMP = path.join(os.tmpdir(), `chain-${Date.now()}`);
fs.mkdirSync(TMP, { recursive: true });
process.env.AIGEN_DATA_DIR = TMP;

const { seedFullWorkforce, FULL_WORKFORCE } = await import('../src/lib/full-workforce-seed.js');
const { readOrg, LEVELS, LEVEL_LABEL, AUTHORITY, EXTERNAL_ACTIONS_REQUIRING_APPROVAL } = await import('../src/lib/orgHierarchy.js');

const r1 = seedFullWorkforce();
const org = readOrg();
const byId = new Map(org.members.map((m) => [m.id, m]));
const nameOf = (id) => (id ? byId.get(id)?.name || 'UNKNOWN' : 'The Genie');
const levelOf = (id) => (id ? byId.get(id)?.level || 'UNKNOWN' : 'genie');
const seeded = new Set(FULL_WORKFORCE.map((d) => d.name.toLowerCase()));

let failed = 0;
const check = (label, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? ' — ' + extra : ''}`);
  if (!cond) failed++;
};

console.log(`org: ${org.departments.length} departments, ${org.members.length} members\n`);

console.log('=== the ladder exists as specified ===');
check('LEVELS.senior is the Senior Manager tier', LEVEL_LABEL[LEVELS.senior] === 'Senior Manager — owns a department', LEVEL_LABEL[LEVELS.senior]);
check('LEVELS.head is the Head tier', LEVEL_LABEL[LEVELS.head] === 'Head — owns a sub-department', LEVEL_LABEL[LEVELS.head]);
check('LEVELS.worker is the Worker tier', LEVEL_LABEL[LEVELS.worker] === 'Worker — reports to a Head', LEVEL_LABEL[LEVELS.worker]);

console.log('\n=== chain: workers -> Head -> Senior Manager -> Genie ===');
{
  const seededMembers = new Set(
    FULL_WORKFORCE.flatMap((d) => [d.head, ...d.members.map((m) => m[0])]).map((s) => String(s).toLowerCase())
  );
  const isSeeded = (m) => seededMembers.has(String(m.name).toLowerCase());

  const workers = org.members.filter((m) => m.level === LEVELS.worker);
  const seededWorkers = workers.filter(isSeeded);
  const badWorkers = seededWorkers.filter((m) => levelOf(m.reportsTo) !== LEVELS.head);
  check('every SEEDED worker reports to a HEAD', badWorkers.length === 0, badWorkers.slice(0, 4).map((m) => `${m.name} -> ${nameOf(m.reportsTo)}`).join('; ') || `${seededWorkers.length} seeded workers`);

  // Orphans from the old org can be off-chain, and that is EXPECTED and must be
  // VISIBLE: "Lead Scout" inherited a parent that the seed promoted to Senior
  // Manager, so its chain is now Head-less. It is already flagged as an orphan
  // awaiting the Boss's decision, so the check reports it rather than forcing a
  // fix or going permanently red.
  const orphanWorkers = workers.filter((m) => !isSeeded(m));
  const offChainOrphans = orphanWorkers.filter((m) => levelOf(m.reportsTo) !== LEVELS.head);
  check('any off-chain worker is a REPORTED orphan, not a silent break',
    offChainOrphans.every((m) => r1.orphanMembers.includes(m.name)),
    offChainOrphans.map((m) => `${m.name} -> ${nameOf(m.reportsTo)}`).join('; ') || 'no off-chain orphans');

  const heads = org.members.filter((m) => m.level === LEVELS.head);
  const badHeads = heads.filter((m) => levelOf(m.reportsTo) !== LEVELS.senior);
  check('every Head reports to a SENIOR MANAGER', badHeads.length === 0, badHeads.slice(0, 4).map((m) => `${m.name} -> ${nameOf(m.reportsTo)}`).join('; ') || `${heads.length} heads`);

  const seededDepts = org.departments.filter((d) => seeded.has(d.name.toLowerCase()));
  const seniors = seededDepts.map((d) => byId.get(d.headId)).filter(Boolean);
  const badSeniors = seniors.filter((s) => s.reportsTo != null);
  check('every Senior Manager reports to the GENIE (null)', badSeniors.length === 0, badSeniors.map((s) => `${s.name} -> ${nameOf(s.reportsTo)}`).join('; ') || `${seniors.length} Senior Managers`);
  check('exactly one Senior Manager per seeded department', seniors.length === seededDepts.length, `${seniors.length} seniors / ${seededDepts.length} depts`);
}

console.log('\n=== authority is DATA, and matches the specification ===');
check('Senior Managers decide without Genie approval', AUTHORITY[LEVELS.senior].decidesWithoutApproval === true);
check('Senior Managers set goals for their Heads', (AUTHORITY[LEVELS.senior].setsGoalsFor || []).includes(LEVELS.head));
check('Senior Managers may create workers', AUTHORITY[LEVELS.senior].canHireWorkers === true);
check('Senior Managers report to the Genie', AUTHORITY[LEVELS.senior].reportsResultsTo === LEVELS.genie);

check('Heads do NOT decide unilaterally', AUTHORITY[LEVELS.head].decidesWithoutApproval === false);
check('Heads set goals for workers', (AUTHORITY[LEVELS.head].setsGoalsFor || []).includes(LEVELS.worker));
check('Heads REQUEST workers rather than creating them', AUTHORITY[LEVELS.head].canHireWorkers === false && AUTHORITY[LEVELS.head].requestsWorkersFrom === LEVELS.senior);
check('Heads report results to the Senior Manager', AUTHORITY[LEVELS.head].reportsResultsTo === LEVELS.senior);

check('Workers report to their Head', AUTHORITY[LEVELS.worker].reportsResultsTo === LEVELS.head);

console.log('\n=== the deliberate limit on autonomy ===');
check('spending money requires approval', EXTERNAL_ACTIONS_REQUIRING_APPROVAL.includes('spend_money'));
check('contacting a customer requires approval', EXTERNAL_ACTIONS_REQUIRING_APPROVAL.includes('contact_customer'));
check('publishing externally requires approval', EXTERNAL_ACTIONS_REQUIRING_APPROVAL.includes('publish_external'));
check('changing a live system requires approval', EXTERNAL_ACTIONS_REQUIRING_APPROVAL.includes('change_live_system'));

console.log('\n=== the seed reports the chain it actually realised ===');
{
  const rc = r1.reportingChain || {};
  const seededMembers = new Set(
    FULL_WORKFORCE.flatMap((d) => [d.head, ...d.members.map((m) => m[0])]).map((s) => String(s).toLowerCase())
  );
  const offChainSeeded = (rc.workersOffChain || []).filter((row) =>
    seededMembers.has(String(row.split(' -> ')[0]).toLowerCase())
  );
  check('no SEEDED worker is off-chain', offChainSeeded.length === 0, offChainSeeded.slice(0, 3).join('; ') || 'all seeded workers -> a Head');
  // Every off-chain worker must be a REPORTED orphan. Asserting the two counts
  // are equal was wrong - I wrote it backwards and it failed while the state was
  // actually correct, because 1 orphan off-chain != 0 seeded off-chain.
  const offChainRows = rc.workersOffChain || [];
  const offChainNames = offChainRows.map((row) => String(row.split(' -> ')[0]).trim());
  const unreported = offChainNames.filter((n) => !r1.orphanMembers.includes(n));
  check('every off-chain worker is REPORTED as an orphan', unreported.length === 0,
    offChainNames.length ? `off-chain: ${offChainNames.join(', ')} — all in orphanMembers: ${r1.orphanMembers.join(', ')}` : 'no off-chain workers');
  check('no Head is off-chain', (rc.headsOffChain || []).length === 0, (rc.headsOffChain || []).slice(0, 3).join('; ') || 'all Heads -> a Senior Manager');
  check('authority is included in the report', !!rc.authority && !!rc.externalActionsRequiringApproval);
  console.log('  per-department chain:');
  for (const d of (rc.departments || []).slice(0, 3)) {
    console.log(`    ${d.department}: ${d.seniorManager} (${d.heads.length} heads, ${d.workers} workers) -> ${d.seniorManagerReportsTo}`);
  }
  if (r1.note2) console.log(`  ${r1.note2}`);
}

console.log('\n=== idempotency ===');
{
  const r2 = seedFullWorkforce();
  check('nothing re-created on a second run', r2.createdDepartments.length === 0 && r2.createdMembers === 0, `${r2.createdDepartments.length} depts / ${r2.createdMembers} members`);
  check('member count stable', r2.members === r1.members, `${r1.members} -> ${r2.members}`);
}

fs.rmSync(TMP, { recursive: true, force: true });
console.log(failed === 0 ? '\nRESULT: chain and authority match the specification' : `\nRESULT: ${failed} assertion(s) FAILED`);
process.exit(failed === 0 ? 0 : 1);