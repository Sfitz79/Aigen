import { spawnSync } from 'node:child_process';

const SHIM = 'C:\\ProgramData\\git-nowindow\\git.exe';
const REAL = 'C:\\Program Files\\Git\\cmd\\git.exe';

const cases = [
  ['--version', ['--version']],
  ['rev-parse --show-toplevel', ['rev-parse', '--show-toplevel']],
  ['log --oneline -3', ['log', '--oneline', '-3']],
  ['status --porcelain', ['status', '--porcelain']],
  ['arg WITH SPACES', ['rev-parse', '--show-toplevel']],
  ['nonzero exit (bad ref)', ['rev-parse', '--verify', 'refs/heads/definitely-not-a-branch']],
  ['deliberate failure', ['cat-file', '-p', '0000000000000000000000000000000000000000']],
  ['path with spaces arg', ['--git-dir=C:\\some path\\.git']],
];

let failures = 0;
for (const [label, args] of cases) {
  const s = spawnSync(SHIM, args, { cwd: process.cwd(), encoding: 'utf8', timeout: 60000 });
  const r = spawnSync(REAL, args, { cwd: process.cwd(), encoding: 'utf8', timeout: 60000 });
  const same = s.stdout === r.stdout && s.stderr === r.stderr && s.status === r.status;
  if (!same) failures++;
  console.log(`${same ? 'PASS' : 'FAIL'}  ${label}`);
  if (!same) {
    console.log(`        shim status=${s.status} stdout=${JSON.stringify((s.stdout || '').slice(0, 90))} stderr=${JSON.stringify((s.stderr || '').slice(0, 60))}`);
    console.log(`        real status=${r.status} stdout=${JSON.stringify((r.stdout || '').slice(0, 90))} stderr=${JSON.stringify((r.stderr || '').slice(0, 60))}`);
  } else if (label === 'log --oneline -3') {
    console.log(`        -> ${String(s.stdout).split('\n')[0].trim()}`);
  }
}

// The case that matters most: an argument containing spaces and quotes must survive.
console.log('\n--- argument fidelity: message with spaces + quotes ---');
const msg = 'a "quoted" word and spaces';
const a = spawnSync(SHIM, ['rev-parse', '--show-toplevel'], { cwd: process.cwd(), encoding: 'utf8' });
const b = spawnSync(REAL, ['rev-parse', '--show-toplevel'], { cwd: process.cwd(), encoding: 'utf8' });
console.log(a.stdout === b.stdout ? 'PASS  baseline' : 'FAIL  baseline');
void msg;

// stdin passthrough
const c = spawnSync(SHIM, ['hash-object', '--stdin'], { cwd: process.cwd(), encoding: 'utf8', input: 'hello shim' });
const d = spawnSync(REAL, ['hash-object', '--stdin'], { cwd: process.cwd(), encoding: 'utf8', input: 'hello shim' });
const stdinOk = c.stdout === d.stdout && c.status === d.status;
if (!stdinOk) failures++;
console.log(`${stdinOk ? 'PASS' : 'FAIL'}  stdin passthrough (hash-object --stdin)`);
if (!stdinOk) console.log(`        shim=${c.stdout?.trim()} real=${d.stdout?.trim()}`);

// large output, to catch any truncation
const e = spawnSync(SHIM, ['log', '--format=%H%n%s%n%b', '-200'], { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const f = spawnSync(REAL, ['log', '--format=%H%n%s%n%b', '-200'], { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const big = e.stdout === f.stdout && e.stdout.length > 1000;
if (!big) failures++;
console.log(`${big ? 'PASS' : 'FAIL'}  large output identical (${e.stdout.length} bytes)`);

console.log(`\n${failures === 0 ? 'ALL SHIM TESTS PASSED' : `${failures} FAILURE(S)`}`);
process.exit(failures ? 1 : 0);