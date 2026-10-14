/**
 * ONE-SHOT REPAIR (2026-10-11) - dismisses Boss-Inbox drafts whose body is
 * model chatter rather than a caption.
 *
 * MEASURED: the live queue held four such drafts. Three created at 13:28 with
 * bodies "---", "Here are the revised social media posts for Facebook and
 * Instagram..." and "Here are the tailored social media posts..."; plus
 * draft-1791654462962-ac1062 (2026-10-10) whose body is a "* **Layout:** Split
 * screen or carousel..." brief. Approving any of them would have put the
 * model's own instructions on the business's Facebook page.
 *
 * SAFETY: dismisses only (never deletes) and only for drafts that fail
 * looksLikeCaption(). Everything else is left byte-identical. Timestamped
 * backup first. Dry-run by default.
 *
 * Usage:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/dismiss-chatter-drafts.mjs [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';

const INBOX = path.join(process.cwd(), '.local', 'boss-inbox.json');
const APPLY = process.argv.includes('--apply');
const stamp = new Date().toISOString();

// Same rules as src/lib/genieTools.js looksLikeCaption().
function looksLikeCaption(text) {
  const s = String(text || '').trim();
  if (s.length < 40) return false;
  if (/^(here (are|is)|here'?s |sure\b|certainly|absolutely|below are|following (are|is)|these (posts?|captions?)|i(?:'|’)?ll\b|of course)/i.test(s)) return false;
  if (/(^|\n)\s*[*_-]?\s*\*\*(layout|platform|caption|post|visual|hashtags?|cta)\b/i.test(s)) return false;
  if (/^#{1,6}\s/.test(s)) return false;
  if (/^(post\s*\d|platform|caption|facebook|instagram|version)\s*[:\-–]/i.test(s)) return false;
  return true;
}

if (!fs.existsSync(INBOX)) {
  console.log(`No live queue at ${INBOX}.`);
  process.exit(0);
}

const live = JSON.parse(fs.readFileSync(INBOX, 'utf8').replace(/^\uFEFF/, ''));
if (!Array.isArray(live)) {
  console.log('Live queue is not an array - refusing to touch it.');
  process.exit(1);
}

const junk = live.filter((d) => !looksLikeCaption(d.message));
console.log(`mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}   drafts=${live.length}   chatter=${junk.length}`);
for (const d of junk) {
  console.log(`  ${d.id} [${d.status}] -> ${JSON.stringify(String(d.message || '').trim().slice(0, 90))}`);
}

if (!APPLY) {
  console.log('\nDry run only. Re-run with --apply to write.');
  process.exit(0);
}
if (!junk.length) {
  console.log('Nothing to dismiss.');
  process.exit(0);
}

const backup = `${INBOX}.pre-chatter-dismiss-${stamp.replace(/[:.]/g, '-')}.bak`;
fs.copyFileSync(INBOX, backup);

const junkIds = new Set(junk.map((d) => d.id));
const next = live.map((d) => (junkIds.has(d.id)
  ? { ...d, status: 'dismissed', dismissedAt: d.dismissedAt || stamp, note: 'Dismissed 2026-10-11: generator returned model chatter, not a caption.' }
  : d));

fs.writeFileSync(INBOX, JSON.stringify(next, null, 2), 'utf8');
console.log(`\nDismissed ${junk.length} chatter drafts. Backup: ${backup}`);
// The post-write check must only look at drafts that are STILL ACTIONABLE.
// An earlier version of this script counted every draft regardless of status and
// printed "UNEXPECTED" on a perfectly correct write, which reads as a failure
// when nothing was wrong.
const stillActionable = next.filter((d) => d.status !== 'dismissed' && !looksLikeCaption(d.message));
console.log(`Post-write check: ${stillActionable.length} ACTIONABLE chatter drafts remain${stillActionable.length ? ' (UNEXPECTED)' : ' - clean'}.`);
for (const d of stillActionable) console.log(`  still actionable: ${d.id} [${d.status}]`);
console.log(`Still awaiting image: ${next.filter((d) => d.status === 'awaiting-image').length}`);