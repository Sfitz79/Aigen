/**
 * DIAGNOSTIC ONLY (repro v3) - runs the real gate N times on the same blocked
 * draft to measure whether the 0/100 is deterministic or intermittent.
 *
 * Context: the same draft blocked at 2026-10-11T13:19 and 13:20 with a literal
 * 0/100, but a single manual run returned 62/100 with detailed reasoning. A
 * gate that gives 0 "sometimes" and 62 "sometimes" is measuring the transport,
 * not the copy - and 0 is presented to the Boss as if the model had condemned
 * the post.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/repro-gate-repeat.mjs [runs]
 */
import fs from 'node:fs';
import path from 'node:path';
import { gateProduction } from '../src/lib/qualityGate.js';

const RUNS = Number(process.argv[2] || 3);

function loadLatest() {
  for (const rel of ['.local/schedule.json', 'public/schedule/schedule.json']) {
    const abs = path.join(process.cwd(), rel);
    if (!fs.existsSync(abs)) continue;
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
    const items = Array.isArray(parsed) ? parsed : (parsed.items || parsed.schedule || []);
    const blocked = items
      .filter((i) => /Quality gate block/.test(String(i.error || '')))
      .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
    if (blocked.length) return { source: rel, item: blocked[0] };
  }
  return null;
}

const found = loadLatest();
const item = found.item;
const platforms = (item.platforms || []).map((p) => (typeof p === 'string' ? p : p.id));

console.log(`draft ${item.id}  runs=${RUNS}`);
for (let n = 1; n <= RUNS; n += 1) {
  const t0 = Date.now();
  let verdict;
  try {
    verdict = await gateProduction({
      content: item.message,
      media: { imageUrl: item.imageUrl, videoUrl: item.videoUrl },
      platforms,
      topic: item.specs?.topic || 'gaming PC deal',
      kind: item.kind || 'marketing',
    });
  } catch (e) {
    console.log(`run ${n}: THREW after ${Date.now() - t0}ms - ${e?.message || e}`);
    continue;
  }
  const unusable = (verdict.integrity?.issues || []).some((i) => /no usable result/i.test(i));
  console.log(
    `run ${n}: ${Date.now() - t0}ms score=${verdict.score} stage=${verdict.stage} ` +
    `unusableResult=${unusable} issues=${(verdict.integrity?.issues || []).length}`
  );
}