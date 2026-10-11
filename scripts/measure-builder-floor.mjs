/**
 * DIAGNOSTIC ONLY - calls the LIVE AI Builder pricing engine through the real
 * code path (fetchBuilderBuild) and prints what the anchor should be TODAY.
 *
 * WHY: the marketing drafts quote GBP 1,416.88, retired on 2026-09-27 as
 * overpriced. The replacement figures written into
 * public/content/verified-market-facts.json are also from 2026-09-27
 * (GBP 971.95 / GBP 1,155.06). The state brief's 2026-10-09 production read
 * measured the 1080p band floor at GBP 1,040 - which CONTRADICTS GBP 971.95.
 * So neither number can be trusted without re-measuring. Rule 1: measure the
 * field through the path that will actually consume it.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/measure-builder-floor.mjs
 */
import { fetchBuilderBuild } from '../src/lib/leadReplies.js';

const CASES = [
  { label: '1440p budget 1000 (the marketing anchor)', budget: 1000, purpose: 'gaming', resolution: '1440P' },
  { label: '1440p budget 1100', budget: 1100, purpose: 'gaming', resolution: '1440P' },
  { label: '1440p budget 1500', budget: 1500, purpose: 'gaming', resolution: '1440P' },
  { label: '1440p budget 800', budget: 800, purpose: 'gaming', resolution: '1440P' },
  { label: '1080p budget 800 (floor probe)', budget: 800, purpose: 'gaming', resolution: '1080P' },
];

for (const c of CASES) {
  const t0 = Date.now();
  try {
    const b = await fetchBuilderBuild({ budget: c.budget, purpose: c.purpose, resolution: c.resolution, pick: 'auto' });
    if (!b) {
      console.log(`${c.label}: NO BUILD RETURNED (${Date.now() - t0}ms)`);
      continue;
    }
    console.log(`${c.label}: all_in_total=GBP ${b.all_in_total} (${Date.now() - t0}ms)`);
    for (const part of b.components || []) {
      if (!part?.name) continue;
      const chip = part.chipset ? ` [${part.chipset}]` : '';
      console.log(`    ${String(part.category || '').toUpperCase()}: ${part.name}${chip}`);
    }
  } catch (e) {
    console.log(`${c.label}: ERROR ${e?.message || e}`);
  }
  console.log('');
}