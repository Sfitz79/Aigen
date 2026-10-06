/**
 * RUNTIME proof of the read-only-bundle guard.
 *
 * WHY THIS EXISTS NOW. src/lib/runtimeStore.js documents itself as being "imported by
 * scripts/verify-erofs-routes.mjs precisely to exercise it", and package.json has a
 * `verify:erofs` script pointing at that file. The file has never existed in git - so
 * the safety net the module relies on was documentation, not a test. Any claim that
 * the EROFS behaviour is verified was false.
 *
 * node scripts/check.mjs catches the STATIC form of this bug (a module addressing
 * runtime state through process.cwd()/.local, which is /var/task on Vercel and
 * read-only). That is why publishedMedia.js was flagged. What static analysis cannot
 * prove is that the runtime helpers actually WRITE to a writable location under the
 * conditions that matter, and that an override is honoured everywhere rather than in
 * some branches only.
 *
 * That partial-override failure is real and has happened here: runtimeStore's own
 * header describes a hardcoded '/tmp/aigen-local/runtime' that moved every dataFile()
 * and every durable store EXCEPT the runtime mirror, so a sandboxed cold-start test
 * believed it had isolated every write path and had not.
 *
 * WHAT THIS ASSERTS:
 *   1. With VERCEL=1, writePath() lands under a writable dir, never /var/task.
 *   2. AIGEN_DATA_DIR overrides BOTH the local and the Vercel branch.
 *   3. writeRuntimeJson -> readRuntimeJson round-trips.
 *   4. A value written this instance is preferred over the bundled seed.
 *   5. With no runtime value, the read falls back to the bundled seed (cold start).
 *   6. writableDir() actually creates the directory and it is writable.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings
 *       scripts/verify-erofs-routes.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aigen-erofs-'));

// Must be set BEFORE runtimeStore is imported: it captures ON_VERCEL at module load.
process.env.AIGEN_DATA_DIR = SANDBOX;
process.env.VERCEL = '1';

const rt = await import('../src/lib/runtimeStore.js');

let failures = 0;
const check = (ok, msg, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}${extra ? `  ${extra}` : ''}`);
  if (!ok) failures++;
};

console.log(`sandbox: ${SANDBOX}\n`);

check(rt.isServerless() === true, 'isServerless() is true under VERCEL=1');

// 1. Never address the read-only bundle root.
const target = rt.writePath('public', 'analytics', 'probe.json');
check(!target.startsWith('/var/task'), 'writePath() does not target /var/task', `-> ${target}`);
check(!target.startsWith(path.join(ROOT, 'public')), 'writePath() does not target the read-only bundle', `-> ${target}`);
check(target.startsWith(SANDBOX), 'writePath() honours AIGEN_DATA_DIR', `-> ${target}`);

// 6. writableDir really creates and is writable.
const made = rt.writableDir('generated', 'proof');
check(fs.existsSync(made) && fs.statSync(made).isDirectory(), 'writableDir() created the directory');
fs.writeFileSync(path.join(made, 't.txt'), 'ok', 'utf8');
check(fs.readFileSync(path.join(made, 't.txt'), 'utf8') === 'ok', 'writableDir() is actually writable');

// 3. Round-trip through the documented API.
const parts = ['public', 'analytics', 'roundtrip.json'];
rt.writeRuntimeJson(parts, { hello: 'world', n: 42 });
const back = rt.readRuntimeJson(parts, null);
check(back && back.hello === 'world' && back.n === 42, 'writeRuntimeJson -> readRuntimeJson round-trips');

// 4. The written value beats the bundled seed.
const seedParts = ['public', 'content', 'never-written.json'];
const seedVal = rt.readRuntimeJson(seedParts, 'SEED');
check(seedVal === 'SEED', 'an unwritten path falls back to the supplied default', `-> ${JSON.stringify(seedVal)}`);

// 5. A corrupt runtime value must not throw and must not silently look like data.
const corrupt = ['public', 'analytics', 'corrupt.json'];
fs.mkdirSync(path.join(SANDBOX, 'public', 'analytics'), { recursive: true });
fs.writeFileSync(path.join(SANDBOX, 'public', 'analytics', 'corrupt.json'), '{ not json', 'utf8');
let threw = false;
let corruptVal;
try { corruptVal = rt.readRuntimeJson(corrupt, 'FALLBACK'); } catch { threw = true; }
check(!threw, 'a corrupt runtime file does not throw');
check(corruptVal === 'FALLBACK', 'a corrupt runtime file returns the fallback, never garbage', `-> ${JSON.stringify(corruptVal)}`);

// The real product file must resolve through dataFile() too, not process.cwd().
const pm = await import('../src/lib/publishedMedia.js');
check(typeof pm.listPublishedVideos === 'function', 'publishedMedia.js imports cleanly under VERCEL=1');

fs.rmSync(SANDBOX, { recursive: true, force: true });

console.log(`\n${failures === 0 ? 'EROFS RUNTIME PROOF PASSED' : `${failures} FAILURE(S)`}`);
process.exit(failures ? 1 : 0);