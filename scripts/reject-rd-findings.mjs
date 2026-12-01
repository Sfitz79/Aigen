#!/usr/bin/env node
/**
 * Reject a batch of R&D findings with a recorded reason, through the durable path.
 *
 * Usage (inside the container):
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings \
 *     scripts/reject-rd-findings.mjs <reason> <id1> [id2 ...]
 *
 * The reason is required and must be a measured fact, not an opinion - a rejected
 * finding is a permanent decision and the next scout run must see why.
 */
import { primeScout, rejectFinding, readRdScout } from '../src/lib/rdScout.js';

const [reason, ...ids] = process.argv.slice(2);
if (!reason || !ids.length) {
  console.error('usage: reject-rd-findings.mjs <reason> <id1> [id2 ...]');
  process.exit(2);
}

await primeScout();
const before = (readRdScout().findings || []).length;
const results = [];
for (const id of ids) {
  const r = await rejectFinding(id, { reason });
  results.push({ id, ok: r.ok, status: r.finding?.status, persisted: r.persisted, ...(r.error ? { error: r.error } : {}) });
  console.log(JSON.stringify(results[results.length - 1]));
}
const after = (readRdScout().findings || []).length;
console.log(JSON.stringify({ before, after, rejected: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length }, null, 2));
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
