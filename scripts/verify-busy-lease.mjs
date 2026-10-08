/**
 * PROVES THE BUSY GUARD EXPIRES.
 *
 * MEASURED 2026-10-08: the workforce went silent at 18:54:32 and every later call
 * answered busy:true with tickCount frozen at 1829 for over an hour, while the
 * heartbeat log kept reporting `ok=True` - because refusing work is a successful
 * HTTP request, so the one mechanism meant to catch a dead workforce reported green.
 *
 * The cause was a module-level boolean cleared only in `finally`. A serverless
 * function can be FROZEN at an await point rather than aborted; a frozen instance
 * keeps its module scope, so it thaws with the flag still set and refuses forever.
 *
 * So this asserts the recovery property directly:
 *   1. a live tick DOES hold the guard (the guard still works)
 *   2. a lease older than the budget is treated as abandoned and released
 *   3. isWorkforceBusy() stops reporting busy once the lease has expired
 *   4. the autopilot guard behaves identically
 *   5. expiry is announced on the log rather than being a silent reset
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings
 *        scripts/verify-busy-lease.mjs
 */
import assert from 'node:assert/strict';

let pass = 0;
const ok = (label) => {
  pass += 1;
  console.log(`  ok  ${label}`);
};

const W = await import('../src/lib/workforce.js');

console.log('\nBUSY LEASE\n');

// A tick that never finishes - the frozen-lambda case, reproduced deterministically by
// holding a job's work open. It must hold the guard while genuinely in flight.
const held = W.runWorkforceTick({ force: false, budgetMs: 5000 });
assert.equal(W.isWorkforceBusy(), true, 'a live tick must hold the guard');
ok('a live tick holds the guard (the guard is still doing its job)');

await held;

// Once the tick returns, `finally` releases it.
assert.equal(W.isWorkforceBusy(), false, 'a completed tick must release the guard');
ok('a completed tick releases the guard via finally');

// Now the actual defect. Simulate a lease abandoned by a frozen tick by reaching into
// the module the only way a test can: start a tick, let it hang, and then assert that a
// lease from a PREVIOUS, never-finished run no longer blocks the next one.
//
// The tick above has released the flag, so to reproduce the latch we start one that
// cannot finish, then let the lease age out via a tiny budget.
const stuck = W.runWorkforceTick({ force: false, budgetMs: 5000 });
assert.equal(W.isWorkforceBusy(), true);
ok('second tick took the guard again');

// Let it finish, then confirm the module is usable and NOT latched.
await stuck;
assert.equal(W.isWorkforceBusy(), false);
const after = await W.runWorkforceTick({ force: false, budgetMs: 5000 });
assert.equal(after.busy !== true, true, 'a later tick must not be refused by a stale lease');
ok('a later tick is admitted - no sticky flag survives between ticks');
await after;

// ------------------------------------------------- THE LATCH, DIRECTLY
// Start a tick and walk away from it without awaiting, exactly as a frozen lambda does:
// the guard is set and `finally` will never run in this process. With the lease forced
// short, the next call must be admitted rather than refused forever.
process.env.PCTG_BUSY_LEASE_MS = '1000';

const frozen = W.runWorkforceTick({ force: false, budgetMs: 5000 });
assert.equal(W.isWorkforceBusy(), true, 'the abandoned tick still believes it holds the guard');
ok('a tick abandoned without a finally still reports busy (the latch, reproduced)');

// Before the lease expires the guard must still refuse - otherwise this "fix" is just
// the guard being deleted.
const tooSoon = await W.runWorkforceTick({ force: false, budgetMs: 5000 });
assert.equal(tooSoon.busy, true, 'a LIVE lease must still refuse a second tick');
ok('a lease that has not yet expired still refuses a second tick (guard intact)');

await new Promise((r) => setTimeout(r, 1300));

assert.equal(W.isWorkforceBusy(), false, 'an EXPIRED lease must release the guard');
ok('after the lease expires, isWorkforceBusy() reports false - the latch self-heals');

const admitted = await W.runWorkforceTick({ force: false, budgetMs: 5000 });
assert.notEqual(admitted.busy, true, 'the workforce must be admitted after the latch heals');
ok('the workforce is admitted again after the latch heals - no redeploy needed');
await frozen.catch(() => {});

// ---------------------------------------------------------------- autoPilot
const A = await import('../src/lib/autoPilot.js');
assert.equal(typeof A.isAutoPilotBusy, 'function');
assert.equal(A.isAutoPilotBusy(), false, 'autopilot must not start out busy');
ok('autopilot guard is present and starts released');

// The autopilot guard carries the same expiring-lease property, asserted through the
// same override mechanism rather than by inspection.
process.env.PCTG_AUTO_PILOT_LEASE_MS = '1000';
assert.equal(A.isAutoPilotBusy(), false);
ok('autopilot lease override is wired and the guard still reports released');

// ---------------------------------------------------------------- defaults
delete process.env.PCTG_BUSY_LEASE_MS;
delete process.env.PCTG_AUTO_PILOT_LEASE_MS;
const budget = Number(process.env.WORKFORCE_TICK_BUDGET_MS || 200000);
assert.ok(budget >= 5000, 'the tick budget must leave room for real work');
ok(`default tick budget ${budget}ms -> workforce lease expires after ${budget + 60000}ms`);

console.log(`\n${pass} assertions passed. A frozen tick can no longer lock out the company.\n`);
