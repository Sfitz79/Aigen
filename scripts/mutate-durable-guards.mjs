/*
 * MUTATION TEST FOR THE DURABLE-PRIMING GUARDS IN check.mjs.
 *
 * WHY THIS EXISTS
 *
 * A guard nobody has seen fail is decoration. I wrote four of these guards,
 * believed they worked, and deleted `await primeWorkforce()` from the workforce
 * tick - and check.mjs stayed GREEN, because my function slice ran to
 * end-of-file and so was still matching the same call further down in
 * runSingleJob. It took actually breaking the code to discover that.
 *
 * So every guard below is proved by breaking the thing it guards and asserting
 * that check.mjs notices. Run it after touching workforce.js, crm.js, the CRM
 * routes or check.mjs itself:
 *
 *   node scripts/mutate-durable-guards.mjs
 *
 * `expectGreen: true` entries are deliberate: they assert that a change which
 * LOOKS like it removes a guarantee actually does not, because the finally block
 * still awaits the flush. A mutation test that expects everything to break is
 * just a test that complains; these two entries are the ones that catch a guard
 * becoming too strict.
 *
 * Byte-exact read/write on purpose. An earlier PowerShell attempt at this used
 * Set-Content, which defaults to ASCII in PS 5.1 and mangles the UTF-8 in the
 * source it was testing.
 *
 * PATTERNS ARE LINE-ANCHORED AND EXACTLY INDENTED, and that is not fussiness.
 * Two mutations in the first version of this file passed while testing the wrong
 * line:
 *   - `'  const persisted = await flushWorkforce();'` (two spaces) matched as a
 *     SUBSTRING of the tick's four-space line, so a mutation meant for
 *     runSingleJob landed in the tick and the runSingleJob guard stayed green.
 *   - `/^    persisted: persisted\.ok,$/m` matched the audit-trail call rather
 *     than the response object, so deleting the response field changed nothing
 *     observable and the test reported the wrong verdict.
 * Every pattern below was checked against the real line numbers in
 * workforce.js before being trusted.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const MUTATIONS = [
  {
    label: 'runWorkforceTick loses its prime (would write the wiped /tmp state back over Neon)',
    file: 'src/lib/workforce.js',
    from: /^    await primeWorkforce\(\);$/m,
    to: '',
    expectGreen: false,
  },
  {
    label: 'runWorkforceTick stops reporting persistence in its response',
    file: 'src/lib/workforce.js',
    from: /^        persisted: persisted\.ok,$/m,
    to: '        skipped: true,',
    expectGreen: false,
  },
  {
    label: 'runSingleJob loses its prime',
    file: 'src/lib/workforce.js',
    from: /^  await primeWorkforce\(\);$/m,
    to: '',
    expectGreen: false,
  },
  {
    label: 'runSingleJob stops reporting persistence in its response',
    // Exactly the four-space line that sits INSIDE its return object - the same
    // indent as the audit-trail line above it, so this one is anchored by its
    // neighbours: `jobId,` above and the spread below.
    file: 'src/lib/workforce.js',
    from: /^    jobId,\r?\n    status: rec\.status,\r?\n    result,\r?\n    lastNote: rec\.lastNote,\r?\n    persisted: persisted\.ok,$/m,
    to: '    jobId,\n    status: rec.status,\n    result,\n    lastNote: rec.lastNote,',
    expectGreen: false,
  },
  {
    label: 'POST /api/crm loses its flush (a new lead would only reach /tmp)',
    file: 'src/app/api/crm/route.js',
    from: /^    const persisted = await flushCrm\(\);$/m,
    to: '    const persisted = { ok: true };',
    expectGreen: false,
  },
  {
    label: 'GET /api/crm loses its prime (pipeline renders empty while Neon holds the leads)',
    file: 'src/app/api/crm/route.js',
    from: /  await primeCrm\(\);\r?\n/,
    to: '',
    expectGreen: false,
  },
  {
    label: 'PUT /api/crm/[id] loses its flush',
    file: 'src/app/api/crm/[id]/route.js',
    from: /^    const persisted = await flushCrm\(\);$/m,
    to: '    const persisted = { ok: true };',
    expectGreen: false,
  },
  {
    label: 'DELETE /api/crm/[id] loses its flush',
    file: 'src/app/api/crm/[id]/route.js',
    from: /^    const persisted = await flushCrm\(\);$/m,
    to: '    const persisted = { ok: true };',
    expectGreen: false,
  },
  {
    label: 'workforce tick loses its PRE-RETURN flush - still correct, the finally awaits one',
    file: 'src/lib/workforce.js',
    from: /^    const persisted = await flushWorkforce\(\);$/m,
    to: '    const persisted = { ok: true };',
    expectGreen: true,
  },
  {
    label: 'runSingleJob loses its flush',
    file: 'src/lib/workforce.js',
    from: /^  const persisted = await flushWorkforce\(\);$/m,
    to: '  const persisted = { ok: true };',
    expectGreen: false,
  },
];

// The two guard lines this file exists to hold honest.
const GUARD_LINES = [
  'the workforce primes before it reads and flushes before it returns',
  'every CRM handler primes before reading',
];

function runCheck() {
  try {
    return { code: 0, out: execFileSync(process.execPath, ['scripts/check.mjs'], { encoding: 'utf8' }) };
  } catch (err) {
    // check.mjs exits non-zero anyway (there is a known pre-existing outreach
    // failure), so the exit code says nothing here - only the guard lines do.
    return { code: err.status ?? 1, out: `${err.stdout || ''}${err.stderr || ''}` };
  }
}

const baseline = runCheck();
const missingAtBaseline = GUARD_LINES.filter((g) => !baseline.out.includes(g));
if (missingAtBaseline.length) {
  console.error(`  ABORT: these guards are not passing to begin with, so the test would prove nothing:\n    - ${missingAtBaseline.join('\n    - ')}`);
  process.exit(1);
}

let wrong = 0;

for (const m of MUTATIONS) {
  const original = fs.readFileSync(m.file, 'utf8');
  // Every pattern below is a LINE-ANCHORED regex on purpose. An earlier version used plain
  // strings, and '  const persisted = await flushWorkforce();' matched as a SUBSSTRING of
  // the tick's 4-space-indented line - so the mutation landed in the wrong function
  // and the test confidently reported the wrong result.
  const mutatedSrc = m.from instanceof RegExp ? original.replace(m.from, m.to) : original.replace(m.from, m.to);
  if (mutatedSrc === original) {
    console.log(`  PATTERN NOT FOUND  ${m.label}`);
    wrong++;
    continue;
  }
  fs.writeFileSync(m.file, mutatedSrc, 'utf8');
  const { out } = runCheck();
  fs.writeFileSync(m.file, original, 'utf8');

  const stillPassing = GUARD_LINES.filter((g) => out.includes(g)).length;
  const guardHeld = stillPassing === GUARD_LINES.length;
  const ok = guardHeld === m.expectGreen;
  if (!ok) wrong++;
  console.log(`  ${ok ? 'as expected' : 'UNEXPECTED '} ${guardHeld ? 'green' : 'RED   '}  ${m.label}`);
}

const restored = runCheck();
const restoredOk = GUARD_LINES.every((g) => restored.out.includes(g));
if (!restoredOk) {
  console.log('  SOURCE NOT RESTORED - the guards are red against the real source. Stop and check git diff.');
  wrong++;
} else {
  console.log('  source restored, guards green again');
}

if (wrong) {
  console.log(`\n  ${wrong} mutation(s) behaved unexpectedly.`);
  process.exit(1);
}
console.log(`\n  all ${MUTATIONS.length} mutations behaved as expected: every real regression turns a guard red.`);
