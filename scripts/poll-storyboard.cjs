const fs = require('fs');
const f = 'C:\\Users\\simon\\OneDrive\\PCTECHGUY\\aigen\\.local\\storyboard-job.json';
const j = JSON.parse(fs.readFileSync(f, 'utf8'));
const BASE = j.base || 'http://localhost:3000';
const deadline = Date.now() + Number(process.argv[2] || 600000);

function fmtStage(s) {
  if (!s) return '';
  let d = '';
  if (s.detail) d = ' | ' + s.detail;
  if (s.scene) d = ' | scene ' + s.scene + '/' + (s.scenes || '?');
  if (s.scenes && !s.scene) d = ' | ' + s.scenes + ' scenes, ' + s.seconds + 's';
  return s.status + d;
}

(async () => {
  let last = '';
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE}/api/advert/status?jobId=${j.jobId}`, { headers: { Cookie: j.cookie } });
      const t = await r.text();
      const job = JSON.parse(t);
      const line = Object.entries(job.stages || {}).map(([k, v]) => `${k}=${fmtStage(v)}`).join('  ');
      if (line !== last) {
        console.log(`[${new Date().toISOString().slice(11, 19)}] stage=${job.stage}/${job.stageStatus} progress=${job.progress}`);
        console.log('   ' + line);
        if (job.error) console.log('   ERROR: ' + job.error);
        if (job.warnings && job.warnings.length) console.log('   WARN: ' + JSON.stringify(job.warnings));
        last = line;
      }
      if (job.stageStatus === 'done' || job.stageStatus === 'error') {
        console.log('\n=== FINAL ===');
        console.log(JSON.stringify(job, null, 2).slice(0, 4000));
        return;
      }
    } catch (e) {
      console.log('poll error:', e.message);
    }
    await new Promise((r) => setTimeout(r, 15000));
  }
  console.log('\n--- poll window expired, job still running ---');
})();
