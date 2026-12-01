import { spawnSync } from 'node:child_process';

const SHIM = 'C:\\ProgramData\\git-nowindow\\git.exe';
console.log('shim exists:', spawnSync('cmd.exe', ['/c', `if exist "${SHIM}" (echo YES) else (echo NO)`], { encoding: 'utf8' }).stdout.trim());

const psCmd = "[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')";
const freshPath = spawnSync('powershell', ['-NoProfile', '-Command', psCmd], { encoding: 'utf8' }).stdout.trim();

// On Windows the environment block is case-insensitive but JavaScript object keys are
// not, so spreading process.env (which carries PATH) and adding Path leaves TWO keys and
// the stale one wins. This is a bug in the TEST, not in the install.
const env = { ...process.env };
delete env.PATH;
delete env.Path;
env.Path = freshPath;

console.log('\nfirst 2 PATH entries in the fresh env:');
freshPath.split(';').slice(0, 2).forEach((p) => console.log('   ' + p));

const w = spawnSync('cmd.exe', ['/c', 'where git'], { encoding: 'utf8', env });
const lines = (w.stdout || '').trim().split(/\r?\n/).filter(Boolean);
console.log('\nwhere git:');
lines.forEach((l) => console.log('   ' + l));
console.log('');
console.log(lines[0] && lines[0].toLowerCase().includes('git-nowindow')
  ? 'PASS  the shim resolves FIRST'
  : 'FAIL  the shim does not win');

const cwd = 'C:\\Users\\simon\\OneDrive\\PCTECHGUY\\aigen';
const via = (cmd) => spawnSync('cmd.exe', ['/c', cmd], { encoding: 'utf8', env, cwd }).stdout || '';
const without = (cmd) => spawnSync('cmd.exe', ['/c', cmd], { encoding: 'utf8', cwd }).stdout || '';

console.log('\nbehaviour identical through the shim:');
for (const c of ['git --version', 'git rev-parse --show-toplevel']) {
  console.log(`   ${c.padEnd(30)} ${via(c).trim() === without(c).trim() ? 'MATCH' : 'DIFFER'}`);
}
const a = via('git status --porcelain').trim().split(/\r?\n/).filter(Boolean).length;
const b = without('git status --porcelain').trim().split(/\r?\n/).filter(Boolean).length;
console.log(`   git status                     ${a === b ? `MATCH (${a} paths)` : `DIFFER (${a} vs ${b})`}`);