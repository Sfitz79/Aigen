const { readFileSync } = require('node:fs');

const wf = JSON.parse(readFileSync('/app/.local/workforce.json', 'utf8'));
const jobs = wf.jobs || {};
console.log('=== WORKFORCE JOBS ===\n');
console.log('  job              status        last run              error');
console.log('  ' + '-'.repeat(84));
for (const [k, j] of Object.entries(jobs)) {
  console.log(
    '  ' + k.padEnd(16) +
    String(j.status || '?').padEnd(13) +
    String(j.lastRun || 'never').padEnd(22) +
    String(j.lastError || '-').slice(0, 40)
  );
}
const stale = Object.entries(jobs).filter(([, j]) => j.lastError);
console.log('\n  jobs with an error:', stale.length);
for (const [k, j] of stale) {
  console.log('   - ' + k + ': ' + String(j.lastError).slice(0, 110));
}