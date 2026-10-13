/**
 * PREFLIGHT - the self-improvement loop that actually runs BEFORE a claim is made.
 *
 * WHY THIS EXISTS (measured, 2026-10-11/13)
 * ------------------------------------------
 * A self-improvement system that only refreshes model intel and research topics cannot
 * catch the failure mode that produced five real errors in one session. Every one of them
 * was the same shape:
 *
 *   1. state a conclusion
 *   2. on one sample / one field / one untested assumption
 *   3. defend it after the evidence contradicted it
 *
 * The lessons already existed as prose in AGENTS.md (rules 1, 4 and 8). They did not help,
 * because prose is not executable and nothing checked it. THIS is executable: each lesson
 * is a rule with an operation type it fires on, a required check, and a stored instance.
 *
 * WHAT IT HONESTLY DOES AND DOES NOT DO
 * -------------------------------------
 * It cannot force the author to run it. What it CAN do, and what is built here:
 *   - the rules are executable and unit-tested, so they are real, not aspirational
 *   - the ledger GROWS from recorded failures (ingestFailure), so it is self-updating
 *   - a failure recorded for a rule makes that rule enforced in npm run check
 *   - the preflight CLI is what gets run before a risky operation
 *
 * Claiming it stops me making mistakes would be exactly the failure this is meant to fix.
 * It makes the specific, named mistake mechanically checkable. That is the honest claim.
 */
import fs from 'node:fs';
import path from 'node:path';

const LEDGER = () => path.join(process.cwd(), 'docs', 'lessons.json');

/** Operation types a caller declares. Kept small and explicit on purpose. */
export const OPS = [
  'claim-from-data',      // a number, count or comparison drawn from a dataset
  'restore-file',         // bringing back a deleted/archived artefact
  'external-assertion',   // a claim about a third-party API/service/account
  'destructive-write',    // update/delete/overwrite of live records
  'publish',              // anything a customer will see
  'catalogue-claim',      // a price/spec a customer may be quoted
];

/**
 * THE LEDGER. Each entry is a real failure that actually happened, with the evidence.
 * `instances` is appended to by ingestFailure() - a lesson with real instances is
 * enforced in check.mjs, one with none is only a reminder.
 */
const SEED = [
  {
    id: 'L1-no-single-sample',
    ops: ['claim-from-data', 'catalogue-claim'],
    rule: 'Do not state a general conclusion from one row, one file or one filter result. State the sample size alongside the number.',
    check: 'Report n= with every figure derived from a dataset, and say what was NOT covered.',
    evidence: 'Filtered gpu.json on the top-level `chipset` field, which does not exist on most rows, and concluded "only 1 of 67 GPUs is priced". Correct read: 53 of 67. The false finding would have become a queued task.',
    instances: 2,
  },
  {
    id: 'L2-check-field-exists',
    ops: ['claim-from-data', 'catalogue-claim'],
    rule: 'Before filtering or reading a field, confirm it is present on the rows you are about to read it from.',
    check: 'Count rows where the field is defined before quoting anything computed from it.',
    evidence: 'Same bug as L1. The field lived in specs.* for most rows and top-level for a few.',
    instances: 2,
  },
  {
    id: 'L3-measure-before-asserting',
    ops: ['external-assertion'],
    rule: 'Never assert a cause about a third party without a live probe that distinguishes the causes.',
    check: 'Run the probe, read the actual status code and payload shape, then state the cause.',
    evidence: 'Asserted "TikTok needs an API audit" without probing. The Boss pushed back. A live creator_info/query returned HTTP 200, error code "ok", with PUBLIC_TO_EVERYONE permitted - the account was fully authorised. My earlier probe used GET and returned a bare nginx 404, which I misread as "no capability".',
    instances: 1,
  },
  {
    id: 'L4-artefact-must-fit',
    ops: ['restore-file', 'destructive-write'],
    rule: 'Before restoring or running an archived artefact, confirm the layout it targets still exists.',
    check: 'Enumerate every path the artefact resolves and confirm each exists BEFORE restoring.',
    evidence: 'Restored pc-builder/master-update.js from git and reported it working. It targets a pre-Laravel layout (src/, src/data, scraped_data/) - none of which exist in the current repo, which is Laravel. The real updater is app/Console/Commands/RefreshComponentPrices.php. The restoration was wrong and would have re-broken the two scheduled tasks.',
    instances: 1,
  },
  {
    id: 'L5-do-not-promote-test-data',
    ops: ['claim-from-data', 'catalogue-claim', 'publish'],
    rule: 'Never present a finding from a fixture, a probe string or a test caption as a finding about real customer-facing data.',
    check: 'Label the source of every quoted string as production data or test data.',
    evidence: 'Wrote "RTX 5070 Ti, which is not a real product" into my own probe caption, then let that stand in a staff brief as though it were a defect in the Boss\'s marketing copy. The card is real; the finding was entirely self-inflicted.',
    instances: 1,
  },
  {
    id: 'L6-retract-immediately',
    ops: ['claim-from-data', 'external-assertion', 'catalogue-claim', 'publish'],
    rule: 'When evidence contradicts a claim already made, retract it in the same reply. Do not let it stand while a later paragraph quietly corrects it.',
    check: 'If a correction appears anywhere in the response, the original claim must be named and withdrawn.',
    evidence: 'The TikTok audit claim and the GBP 643.94 GPU price were both corrected only after the Boss pressed, several turns later.',
    instances: 3,
  },
  {
    id: 'L7-verify-the-live-path',
    ops: ['publish', 'catalogue-claim'],
    rule: 'A green local result is not a green production result. Verify against the code path that actually runs.',
    check: 'Exercise the real route/CLI/API that ships, not an import of the module directly.',
    evidence: 'Fixed mediaGroundTruth in source and declared success while the RUNNING BUILD still contained the old code. Also published through a direct `node` harness that cannot resolve the app\'s extensionless imports - a failure that never happens in production.',
    instances: 3,
  },
  {
    id: 'L8-rate-limit-is-not-validation',
    ops: ['external-assertion'],
    rule: 'A 429 proves the request reached the limiter. It proves nothing about whether the payload was valid.',
    check: 'Never treat a rate-limit response as evidence that a request shape is correct.',
    evidence: 'A minimal TikTok payload returned HTTP 429 and I briefly read that as "the shape passed validation". The limiter short-circuits before validation, so it said nothing at all.',
    instances: 1,
  },
];

function readLedger() {
  try {
    const raw = JSON.parse(fs.readFileSync(LEDGER(), 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(raw.lessons) && raw.lessons.length) return raw;
  } catch { /* first run */ }
  return { version: 1, lessons: SEED };
}

function writeLedger(l) {
  fs.mkdirSync(path.dirname(LEDGER()), { recursive: true });
  fs.writeFileSync(LEDGER(), JSON.stringify(l, null, 2), 'utf8');
}

/**
 * THE CHECK. Returns the rules that fire for an operation, with what must be done.
 *
 * @param {string} op      one of OPS
 * @param {object} detail  free-form context, recorded in the result for the caller
 */
export function preflight(op, detail = {}) {
  if (!OPS.includes(op)) {
    return { ok: false, error: `Unknown operation type "${op}". Known: ${OPS.join(', ')}` };
  }
  const ledger = readLedger();
  const fired = ledger.lessons
    .filter(l => l.ops.includes(op))
    .map(l => ({ id: l.id, rule: l.rule, check: l.check, instances: l.instances ?? 0 }));
  return {
    ok: true,
    op,
    detail,
    fired,
    // A rule that has actually caused an error is "enforced"; one that has not is advisory.
    enforced: fired.filter(f => f.instances > 0).map(f => f.id),
    advisory: fired.filter(f => !f.instances).map(f => f.id),
    summary: fired.length
      ? `${fired.length} rule(s) apply to "${op}":\n` + fired.map(f => `  - ${f.id}: ${f.check}`).join('\n')
      : `No recorded lesson applies to "${op}". That is not the same as there being nothing to check.`,
  };
}

/**
 * Record a real failure so the ledger grows. Returns the lesson id.
 *
 * NOTE the three-state return, which is deliberate and was itself a bug once: an earlier
 * version returned {ok:false} for BOTH "that lesson does not exist" and "I refused to do
 * that", and the harvest script printed "already present" for every row and silently
 * added nothing. That is precisely the silent-fallback failure this ledger exists to
 * prevent, committed inside the tool meant to prevent it. Distinguish them properly:
 *   - exists:true  -> counted, nothing written (safe to re-run)
 *   - reason:'unknown-lesson' -> the id is not in the ledger; caller should ADD it
 *   - reason:'invalid-op' -> the op is not in OPS
 */
export function ingestFailure({ op, summary, evidence, lessonId = null, ops = null, check = null }) {
  if (!OPS.includes(op)) return { ok: false, reason: 'invalid-op', error: `Unknown operation type "${op}"` };
  const ledger = readLedger();
  if (lessonId) {
    const l = ledger.lessons.find(x => x.id === lessonId);
    if (!l) {
      // The id is authoritative and not present: ADD it. Returning an error here is what
      // made the first harvest print "already present" eight times and add nothing - it
      // reported a miss as a no-op. A harvest that cannot introduce a new lesson is not
      // a harvest.
      if (!summary) return { ok: false, exists: false, reason: 'unknown-lesson', error: `Lesson "${lessonId}" is not in the ledger and no summary was given to create it` };
      const created = {
        id: lessonId,
        ops: Array.isArray(ops) && ops.length ? ops.filter(o => OPS.includes(o)) : [op],
        rule: summary,
        check: check || summary,
        evidence: evidence || '(none recorded)',
        instances: 1,
      };
      if (!created.ops.length) return { ok: false, exists: false, reason: 'invalid-op', error: `Lesson "${lessonId}" targets no valid operation types` };
      ledger.lessons.push(created);
      writeLedger(ledger);
      return { ok: true, exists: false, reason: 'added', id: lessonId, instances: 1 };
    }
    l.instances = (l.instances ?? 0) + 1;
    if (evidence) l.evidence = `${l.evidence}\n    [instance ${l.instances}] ${evidence}`;
    writeLedger(ledger);
    return { ok: true, exists: true, reason: 'counted', id: lessonId, instances: l.instances };
  }
  const id = `L${ledger.lessons.length + 1}-${String(op).replace(/[^a-z]+/gi, '-').toLowerCase()}`;
  ledger.lessons.push({
    id, ops: [op], rule: summary,
    check: summary, evidence: evidence || '(none recorded)', instances: 1,
  });
  writeLedger(ledger);
  return { ok: true, exists: false, id, instances: 1, reason: 'added' };
}

export function allLessons() { return readLedger().lessons; }

/** Used by check.mjs: a lesson with a real instance must have a usable rule and check. */
export function lessonIntegrity() {
  const problems = [];
  for (const l of readLedger().lessons) {
    if (!l.id || !l.rule || !l.check) problems.push(`${l.id || '(no id)'} is missing id/rule/check`);
    if (!Array.isArray(l.ops) || !l.ops.length) problems.push(`${l.id} has no operations`);
    for (const o of l.ops || []) if (!OPS.includes(o)) problems.push(`${l.id} targets unknown op "${o}"`);
    if ((l.instances ?? 0) > 0 && !l.evidence) problems.push(`${l.id} has instances but no evidence`);
  }
  return problems;
}
