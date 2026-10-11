/**
 * DIAGNOSTIC ONLY (repro v2) - calls the REAL gateProduction() on the exact
 * draft that the Owner Portal failed to publish, and dumps the whole verdict.
 *
 * Why v2: repro v1 proved the Ollama judge CAN return valid JSON (it scored
 * 28/100 with real reasoning about the quoted price). So the production 0/100
 * is either the full prompt tipping the context window, or the model genuinely
 * answering 0 under the full judge prompt. Only the real function settles it.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/repro-gate-real.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { gateProduction } from '../src/lib/qualityGate.js';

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
const item = found?.item;
if (!item) {
  console.log('No quality-gate-blocked draft found in any schedule store.');
  process.exit(0);
}

console.log('draft id  :', item.id);
console.log('published :', item.publishedAt);
console.log('image     :', item.imageUrl);

const t0 = Date.now();
const verdict = await gateProduction({
  content: item.message,
  media: { imageUrl: item.imageUrl, videoUrl: item.videoUrl },
  platforms: (item.platforms || []).map((p) => (typeof p === 'string' ? p : p.id)),
  topic: item.specs?.topic || 'gaming PC deal',
  kind: item.kind || 'marketing',
});
console.log(`--- verdict in ${Date.now() - t0}ms`);
console.log(JSON.stringify(verdict, null, 2));