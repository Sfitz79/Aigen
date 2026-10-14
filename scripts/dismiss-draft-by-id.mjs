/**
 * ONE-SHOT REPAIR - dismisses a chatter draft THROUGH THE APP'S OWN FUNCTIONS.
 *
 * Why this exists: scripts/dismiss-chatter-drafts.mjs edited
 * .local/boss-inbox.json directly and reported success, but the running server
 * holds its own in-memory copy of the queue. The next write from the server
 * rewrote the file from that copy and RESURRECTED the dismissed draft —
 * draft-1791726205592-47d8e0 came back as awaiting-image after it had been
 * dismissed and backed up. A file edit that the app does not know about is not
 * a state change; it is a race the server wins.
 *
 * This calls primeInbox() -> dismissDraft() -> flushInbox(), which is the same
 * path the API route uses, so the change survives.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/dismiss-draft-by-id.mjs <draftId> [reason]
 */
import { primeInbox, flushInbox, readInbox, dismissDraft } from '../src/lib/bossInbox.js';

const id = process.argv[2];
const reason = process.argv[3] || 'Dismissed 2026-11: generator returned model chatter / a labelled report, not a caption.';

if (!id) {
  console.log('usage: dismiss-draft-by-id.mjs <draftId> [reason]');
  process.exit(2);
}

await primeInbox();
const before = readInbox();
const target = before.find((d) => d.id === id);
if (!target) {
  console.log(`No draft with id ${id}. Queue holds ${before.length}.`);
  process.exit(1);
}
console.log(`before: [${target.status}] ${JSON.stringify(String(target.message || '').trim().slice(0, 100))}`);

dismissDraft(id);
await flushInbox();

const after = readInbox().find((d) => d.id === id);
console.log(`after : [${after?.status}] note=${after?.note}`);
console.log(after?.status === 'dismissed' ? 'OK - dismissed through the durable path.' : 'FAILED - status did not change.');
process.exit(after?.status === 'dismissed' ? 0 : 1);