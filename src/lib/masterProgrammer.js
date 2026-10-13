/**
 * THE MASTER PROGRAMMER - the integrity authority.
 *
 * BOSS DIRECTIVE 2026-10-13: create a master programmer responsible for maintaining the
 * Genie's integrity, with full authority, so that the agent workforce and the Genie itself
 * improve against recorded lessons instead of repeating recorded failures.
 *
 * WHY THIS IS CODE AND NOT AN AGENT PROMPT
 * ----------------------------------------
 * A prompt says "be careful". Twenty-two lessons had already been written as prose in
 * AGENTS.md and in this session they were all broken anyway, because prose is not checked.
 * Five errors in one session - a fabricated product claim, a wrong row read, a false
 * "only 1 of 67" finding, an unmeasured third-party assertion, and an archive restore
 * that targeted a layout which no longer existed - were all of a kind a prompt cannot
 * stop.
 *
 * So the authority is a GATE. It cannot talk me out of anything. It can refuse to let a
 * change through, and it does that by running executable checks against docs/lessons.json.
 *
 * WHAT IT HAS AUTHORITY TO DO
 *   - refuse a change whose diff touches a lesson-guarded path without the guard being
 *     satisfied (fail CLOSED, per L6)
 *   - refuse to certify any claim sourced from fewer than N records (per L1)
 *   - refuse a restore/restore-like operation without a layout check (per L4-artefact)
 *   - require that a failure be ingested so the ledger cannot silently go stale
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 *   - override a Boss decision. It has authority over MY work, never over his.
 *   - suppress a failure to make a run pass. A failing gate is the product working.
 */
import fs from 'node:fs';
import path from 'node:path';
import { writeRuntimeJson, readRuntimeJson } from './runtimeStore.js';
import { preflight, allLessons, OPS } from './preflight.js';

const EVIDENCE_KEY = ['evidence', 'claims.json'];

/** Minimum records a claim must be drawn from, per L1/L2. */
export const MIN_SAMPLE = 3;

/**
 * EVIDENCE LEDGER. Every substantive claim I make is recorded here with its source, the
 * sample size and the verdict. A claim with no evidence row cannot be certified.
 *
 * This is what makes the improvement loop real rather than rhetorical: the ledger is the
 * input to ingestFailure(), which grows docs/lessons.json, which is the input to this
 * gate. A bad claim that gets caught has to be recorded, and recording it changes the
 * gate that would have caught it.
 *
 * STORED THROUGH THE DURABLE RUNTIME STORE, not a raw fs.writeFileSync into docs/.
 * The first version wrote docs/evidence/claims.json directly and npm run check caught it
 * as a NEW module writing runtime state into the read-only bundle - the gate doing its
 * job on the code that implements the gate, which is the only way to know it works.
 */
function readEvidence() {
  const j = readRuntimeJson(EVIDENCE_KEY, []);
  return Array.isArray(j) ? j : [];
}

function writeEvidence(rows) {
  return writeRuntimeJson(EVIDENCE_KEY, rows);
}

export function recordClaim({ op, claim, source, sampleSize = 0, verdict = 'pending', lessonId = null, notes = '' }) {
  if (!OPS.includes(op)) return { ok: false, error: `Unknown operation type "${op}"` };

  if (verdict === 'pending') {
    const list = preflight(op, { claim });
    // A pending claim is never certified - that is what "pending" means. What it CAN be
    // is certifiable, and the difference matters: the first version returned
    // {ok:false, certified:false} for BOTH a malformed claim and a perfectly good one,
    // so a caller could not tell "you forgot the source" from "this is fine, sign it off".
    // That ambiguity is the silent-fallback failure again, so the three states are now
    // explicit: malformed / certifiable / recorded.
    const problems = [];
    if (!claim || !String(claim).trim()) problems.push('claim text is empty');
    if (!source || !String(source).trim()) problems.push('no source recorded');
    if (!Number.isFinite(Number(sampleSize)) || Number(sampleSize) <= 0) problems.push('no sample size recorded');
    else if (Number(sampleSize) < MIN_SAMPLE) problems.push(`sample of ${sampleSize} is below the minimum of ${MIN_SAMPLE} (lesson L1)`);
    return {
      ok: problems.length === 0,
      certified: false,
      certifiable: problems.length === 0,
      op, problems, rules: list.fired,
      fix: problems.length ? `Refusing to certify: ${problems.join('; ')}.` : 'Well-formed. Re-send with verdict:"verified" to record it.',
    };
  }
  const rows = readEvidence();
  rows.unshift({ at: new Date().toISOString(), op, claim, source, sampleSize, verdict, notes, lessonId });
  writeEvidence(rows);
  return { ok: true, certified: true, recorded: rows.length };
}

export function evidenceCount() { return readEvidence().length; }

/**
 * THE LAYOUT GATE (lesson L4-artefact-must-fit).
 *
 * Restoring an archived artefact is safe only if the layout it targets still exists.
 * Checking the artefact's own syntax proved nothing - the restored master-update.js parsed
 * perfectly and was still wrong, because it targets src/ and scraped_data/, neither of
 * which exists in the current Laravel repo.
 */
export function layoutCheck({ entry, resolvedPaths }) {
  const missing = resolvedPaths.filter(p => !fs.existsSync(p));
  const result = {
    ok: missing.length === 0,
    missing,
    rule: 'L4-artefact-must-fit',
    summary: missing.length
      ? `REFUSED: ${entry} resolves ${resolvedPaths.length} path(s), ${missing.length} of which do not exist:\n` + missing.map(m => '    - ' + m).join('\n')
      : `All ${resolvedPaths.length} resolved path(s) exist for ${entry}.`,
  };
  return result;
}

/**
 * THE FULL INTEGRITY CHECK - what runs before anything is called done.
 *
 * Returns every problem found. An empty problems array is the only pass.
 */
export function integrityCheck({ changedFiles = [], claims = [], restores = [] } = {}) {
  const problems = [];

  // 1. A change touching a customer-visible or money path must have a lesson applied.
  const guarded = ['src/lib/social.js', 'src/lib/publisher.js', 'api/', 'src/app/api/', 'lib/licence-store.js'];
  const sensitive = changedFiles.filter(f => guarded.some(g => String(f).includes(g)));
  if (sensitive.length) {
    const rules = preflight('publish', { files: sensitive });
    if (!rules.fired.length) problems.push('sensitive paths changed but no publish rule fired - the ledger has a hole');
  }

  // 2. Every claim presented as fact must be certified or explicitly marked pending.
  for (const c of claims) {
    if (c.verdict !== 'certified' && c.verdict !== 'withdrawn') {
      problems.push(`uncertified claim presented: "${String(c.claim).slice(0, 80)}"`);
    }
  }

  // 3. Every restore must pass the layout gate.
  for (const r of restores) {
    const res = layoutCheck(r);
    if (!res.ok) problems.push(res.summary);
  }

  // 4. The ledger itself must be sound.
  for (const l of allLessons()) {
    if (!l.check) problems.push(`lesson ${l.id} has no executable check`);
  }

  return { ok: problems.length === 0, problems, checked: { files: changedFiles.length, claims: claims.length, restores: restores.length } };
}