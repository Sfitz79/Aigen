#!/usr/bin/env node
/**
 * Mark an R&D finding implemented, with evidence the process can actually see.
 *
 * Usage (inside the container):
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings \
 *     scripts/mark-finding-implemented.mjs <findingId> <note> <evidencePath> [evidencePath...]
 *
 * Refuses if any evidence path does not exist - an "implemented" stamp is a claim
 * about shipped code, so it must be backed by a file, not by intent.
 */
import { primeScout, markFindingImplemented } from '../src/lib/rdScout.js';

const [findingId, note, ...evidence] = process.argv.slice(2);
if (!findingId || !evidence.length) {
  console.error('usage: mark-finding-implemented.mjs <findingId> <note> <evidencePath...>');
  process.exit(2);
}

await primeScout();
const result = await markFindingImplemented(findingId, { evidence, note: note || '' });
console.log(JSON.stringify({
  ok: result.ok,
  persisted: result.persisted,
  id: findingId,
  status: result.finding?.status,
  implementedAt: result.finding?.implementedAt,
  evidence: result.finding?.implementationEvidence,
  ...(result.error ? { error: result.error } : {}),
}, null, 2));
process.exitCode = result.ok ? 0 : 1;
