/**
 * Watches the 11-scene acceptance storyboard to completion.
 *
 * Written because the render takes hours (measured: ~103 s/it x 20 steps
 * ~= 34 min of diffusion per scene, x 11 scenes) and eyeballing it with
 * one-shot polls loses the timeline. The log is the evidence.
 */
const fs = require('fs');
const path = require('path');

const JOB_FILE = 'C:/Users/simon/OneDrive/PCTECHGUY/aigen/.local/storyboard-job.json';
const LOG_FILE = 'C:/Users/simon/OneDrive/PCTECHGUY/aigen/.local/storyboard-monitor.log';
const MAX_MS = Number(process.argv[2] || 8 * 60 * 60 * 1000);

function log(line) {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const out = `[${ts}] ${line}`;
  console.log(out);
  fs.appendFileSync(LOG_FILE, out + '\n');
}

(async () => {
  const job = JSON.parse(fs.readFileSync(JOB_FILE, 'utf8'));
  const started = Date.now();
  let lastScene = -1;
  let lastStage = '';
  let failures = 0;

  log(`monitor started for job ${job.jobId} via ${job.base}`);

  while (Date.now() - started < MAX_MS) {
    await new Promise((r) => setTimeout(r, 60000));
    let s = null;
    let q = null;
    try {
      const r = await fetch(`${job.base}/api/advert/status?jobId=${job.jobId}`, {
        headers: { Cookie: job.cookie },
        signal: AbortSignal.timeout(20000),
      });
      s = await r.json();
    } catch (e) {
      failures++;
      log(`WARN status poll failed (${failures}): ${e.message}`);
      continue;
    }
    try {
      const qr = await fetch('http://127.0.0.1:8188/queue', { signal: AbortSignal.timeout(10000) });
      q = await qr.json();
    } catch { q = null; }

    const v = s.stages && s.stages.video ? s.stages.video : {};
    const scene = v.scene || 0;
    const qd = q ? `q(run=${q.queue_running.length},pend=${q.queue_pending.length})` : 'q(unknown)';

    if (scene !== lastScene || s.stage !== lastStage) {
      const mins = ((Date.now() - started) / 60000).toFixed(0);
      log(`stage=${s.stage}/${s.stageStatus} scene=${scene}/${v.scenes || '?'} ${qd} elapsed=${mins}m  ${v.detail || ''}`);
      lastScene = scene;
      lastStage = s.stage;
    } else if (failures === 0) {
      const mins = ((Date.now() - started) / 60000).toFixed(0);
      log(`  ...still stage=${s.stage}/${s.stageStatus} scene=${scene}/${v.scenes || '?'} ${qd} elapsed=${mins}m`);
    }

    if (s.stageStatus === 'done' || s.stageStatus === 'error' || s.stageStatus === 'failed') {
      log(`JOB ${s.stageStatus.toUpperCase()} after ${((Date.now() - started) / 60000).toFixed(0)}m`);
      log('final: ' + JSON.stringify(s.stages));
      process.exit(s.stageStatus === 'done' ? 0 : 1);
    }
  }
  log('monitor window expired with the job still running');
  process.exit(2);
})();
