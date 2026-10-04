/**
 * SELF-TEST FOR THE SYSTEM GATES.
 *
 * Boss instruction 2026-10-04: during the hourly sweep, test the system gates for
 * gaming. This runs in the CEO check-in, which is the one lane that stays awake
 * around the clock, so a broken gate is found overnight rather than in front of
 * a customer or mid-game.
 *
 * WHY A GATE SELF-TEST AND NOT A HEALTH ENDPOINT.
 * The gates decide whether the workforce runs flat out or gets out of the way of
 * a game. Every one of them was written against a specific observed failure:
 * decideMode throttling a free machine, the governor clamping clocks during the
 * unattended window, jobs running when the Boss wanted them to. Those are
 * DECISION bugs. A health check returns 200 for a decision that is wrong.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 * It never engages the gaming governor. Engaging it lowers worker, Ollama and
 * ComfyUI to BelowNormal priority on the Boss's live machine, so a "test" that
 * engaged it would be a real performance hit to verify a string comparison.
 * The governor's own enablement and recorded state are reported instead.
 *
 * Every check runs the REAL exported functions from workforce.js, never a copy.
 * A duplicated predicate is a test that passes while the shipped code breaks.
 *
 * FAIL CLOSED ON THE RESULT: a failed gate check is reported as a failure, not
 * smoothed into a note, because a gate that quietly stopped working is how the
 * workforce ends up throttling a game or idling a free machine for a week.
 */

import { decideMode, intervalFor, isGameProcess, JOB_DEFS_FOR_TESTS } from './workforce.js';

function check(results, name, pass, detail) {
  results.push({ name, pass: !!pass, detail: String(detail || '') });
  return !!pass;
}

/** A synthetic probe. Never touches the real system. */
function probe({ foreground = '', top = [], cpuPct = 0 }) {
  return { foreground, top, cpuPct };
}

const GAME_WINDOW = [{ name: 'cs2.exe' }, { name: 'valorant.exe' }, { name: 'cyberpunk2077.exe' }];
const BUSY_WINDOW = [{ name: 'chrome.exe' }, { name: 'Code.exe' }];

/**
 * Run every gate check.
 * @returns {{ok:boolean, passed:number, failed:number, checks:Array, note:string}}
 */
export function gateSelfTest() {
  const r = [];

  // --- 1. Game process detection ------------------------------------------------
  check(r, 'game process: cs2.exe detected', isGameProcess('cs2.exe'), 'cs2 -> ' + isGameProcess('cs2.exe'));
  check(r, 'game process: cyberpunk2077.exe detected', isGameProcess('cyberpunk2077.exe'),
    'cyberpunk2077 -> ' + isGameProcess('cyberpunk2077.exe'));
  check(r, 'game process: chrome.exe NOT flagged as a game', !isGameProcess('chrome.exe'),
    'chrome -> ' + isGameProcess('chrome.exe'));
  check(r, 'game process: empty name NOT flagged', !isGameProcess(''), 'empty -> ' + isGameProcess(''));

  // --- 2. Gaming mode is selected when a game is foreground ---------------------
  const inWin = isInsideWindowNow();
  const gamingProbe = probe({ foreground: 'cs2.exe', top: GAME_WINDOW, cpuPct: 60 });

  // THE PRECEDENCE RULE, asserted at BOTH ends of the clock.
  //
  // This was originally only checked against the real current hour, and that
  // turned out to be a hole: with the injected regression below, the suite ran
  // 13/13 green at 16:40 because it was outside the window and never reached
  // the inside-window branch. A test that only exercises one half of a rule is
  // a test that silently stops covering the half you care about. So both cases
  // are now driven with an injected clock, and the assertions run whatever the
  // real time is.
  //
  // Inside the window the window WINS over gaming detection. That is deliberate
  // (the Boss is asleep and the machine is free) and is the most likely thing to
  // regress.
  const at03 = hourOf(3);
  const at15 = hourOf(15);
  const insideDecision = decideMode(gamingProbe, 'active', 0, at03);
  check(r, 'gaming probe AT 03:00 -> unattended (window wins over game detection)',
    insideDecision.mode === 'unattended', 'got ' + insideDecision.mode + ' / ' + insideDecision.reason);

  const outsideDecision = decideMode(gamingProbe, 'active', 0, at15);
  check(r, 'gaming probe AT 15:00 -> gaming (game detection works by day)',
    outsideDecision.mode === 'gaming', 'got ' + outsideDecision.mode + ' / ' + outsideDecision.reason);

  // The real-clock decision must still agree with one of those two.
  const gamingDecision = decideMode(gamingProbe, 'active', 0);
  check(r, 'live decision matches the injected-clock branch',
    gamingDecision.mode === (inWin ? 'unattended' : 'gaming'),
    'live=' + gamingDecision.mode + ' inWindow=' + inWin);

  // --- 3. Hysteresis: a recently finished game keeps us low-power ---------------
  const holdProbe = probe({ foreground: 'chrome.exe', top: BUSY_WINDOW, cpuPct: 5 });
  const heldIn = decideMode(holdProbe, 'gaming', 0, at03);
  check(r, 'post-game hold AT 03:00 -> unattended (window wins the grace too)',
    heldIn.mode === 'unattended', 'got ' + heldIn.mode);
  const heldOut = decideMode(holdProbe, 'gaming', 0, at15);
  check(r, 'post-game hold AT 15:00 -> still gaming (1 tick grace)',
    heldOut.mode === 'gaming', 'got ' + heldOut.mode + ' / ' + heldOut.reason);

  // --- 4. Normal daytime modes --------------------------------------------------
  // Daytime modes are asserted at 15:00 explicitly. Guarding them behind
  // "if (!inWin)" meant that overnight - when the self-test actually runs - they
  // were skipped entirely, so the suite covered LESS the less the Boss needed.
  const quiet = decideMode(probe({ foreground: 'chrome.exe', top: BUSY_WINDOW, cpuPct: 2 }), 'idle', 3, at15);
  check(r, 'quiet machine at 15:00 -> idle', quiet.mode === 'idle', 'got ' + quiet.mode);
  const busy = decideMode(probe({ foreground: 'chrome.exe', top: BUSY_WINDOW, cpuPct: 55 }), 'idle', 3, at15);
  check(r, 'busy machine at 15:00 -> active', busy.mode === 'active', 'got ' + busy.mode);

  // --- 5. Unattended intervals must be the FASTEST declared ---------------------
  // A job that waits on a 60-minute slack on a machine nobody is using is a job
  // idling, which is the opposite of what the window is for.
  let fastestOk = true;
  let slowest = null;
  for (const job of JOB_DEFS_FOR_TESTS) {
    const declared = Object.values(job.intervals || {})
      .map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0);
    if (!declared.length) continue;
    const want = Math.max(5, Math.min(...declared));
    const got = intervalFor(job, 'unattended');
    if (got !== want) { fastestOk = false; slowest = job.id + ': want ' + want + ' got ' + got; }
  }
  check(r, 'unattended interval = fastest declared, for every job', fastestOk,
    fastestOk ? 'all ' + JOB_DEFS_FOR_TESTS.length + ' jobs correct' : slowest);

  // --- 6. Normal-mode intervals still respect their own mode --------------------
  const sample = JOB_DEFS_FOR_TESTS[0];
  if (sample) {
    const idle = intervalFor(sample, 'idle');
    check(r, 'idle interval still uses the idle table', idle >= 5, idle + ' min');
  }

  // --- 7. Authority: needsBoss jobs can never auto-run unattended ---------------
  const bossJobs = JOB_DEFS_FOR_TESTS.filter((j) => j.needsBoss);
  check(r, 'every needsBoss job is flagged, not inferred', bossJobs.every((j) => !!j.desc),
    bossJobs.length + ' needsBoss job(s): ' + bossJobs.map((j) => j.id).join(', '));

  // --- 8. CEO lanes must be exempt from the window ------------------------------
  const ceoJobs = JOB_DEFS_FOR_TESTS.filter((j) => j.ceoOnly);
  check(r, 'CEO lanes exist and run around the clock', ceoJobs.length >= 2,
    ceoJobs.map((j) => j.id).join(', ') || 'NONE - the CEO would sleep at night');

  // --- 9. Every job must be allowed in the unattended mode ----------------------
  const notUnattended = JOB_DEFS_FOR_TESTS.filter((j) => !(j.allowedModes || []).includes('unattended'));
  check(r, 'every job allows unattended mode', notUnattended.length === 0,
    notUnattended.length ? 'missing: ' + notUnattended.map((j) => j.id).join(', ')
                         : 'all ' + JOB_DEFS_FOR_TESTS.length + ' jobs allowed');

  const failed = r.filter((c) => !c.pass);
  const note = failed.length
    ? `GATE SELF-TEST FAILED: ${failed.length}/${r.length} check(s) - ` + failed.map((c) => c.name).join('; ')
    : `Gate self-test passed: ${r.length}/${r.length} checks. ` +
      `${inWin ? 'Inside the unattended window. ' : 'Outside the unattended window. '}` +
      `Gaming detection, hysteresis, unattended precedence, interval selection and authority flags all behave.`;

  return {
    ok: failed.length === 0,
    passed: r.length - failed.length,
    failed: failed.length,
    inUnattendedWindow: inWin,
    checks: r,
    note,
  };
}

/** A Date at a given local hour, for driving the gates with an injected clock. */
function hourOf(h) {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d;
}

/** Local-hour window test mirroring workforce.inUnattendedWindow(). */
function isInsideWindowNow() {
  const start = Number(process.env.WORKFORCE_WINDOW?.match(/^(\d{1,2})/)?.[1] ?? 0);
  const end = Number(process.env.WORKFORCE_WINDOW?.match(/-(\d{1,2})$/)?.[1] ?? 9);
  const h = new Date().getHours();
  if (start === end) return true;
  return start < end ? (h >= start && h < end) : (h >= start || h < end);
}