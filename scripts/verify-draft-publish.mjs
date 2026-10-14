#!/usr/bin/env node
/*
 * Proof that "Approve & auto-post" cannot report a publish that never happened.
 *
 * Run:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-draft-publish.mjs
 *
 * THE BUG THIS EXISTS FOR. The Owner Portal's approve button was reported as
 * "nothing happens, or if it does it needs cleared". Two separate defects, both
 * quiet:
 *
 *   1. bossInbox.approveDraft(id, { immediate: true }) wrote
 *      `status: 'published'` into the schedule. Nothing in that function talks to
 *      Facebook or Instagram. It recorded a publish that had not been attempted.
 *   2. The panel rendered EVERY draft, including approved ones, so the row stayed
 *      in the queue after a successful approve - and it called setDrafts(), which
 *      is not a state setter in that component at all.
 *
 * A false "published" is the worst possible class of bug here. Mandate 13 protects
 * a 100% five-star reputation, and a Boss who is told an advert is live will not
 * check his pages. So this proves the negative claim directly, against the real
 * modules, with no network and no live state.
 *
 * HOW IT PUBLISHES WITHOUT NETWORKING. The sandbox draft targets `linkedin`, which
 * platformAvailability.js disables by default, so publishPost returns ok:false with
 * an explanatory reason and never opens a socket. That is a real publish attempt
 * that genuinely fails, which is exactly the case the old code lied about.
 *
 * Sandbox: AIGEN_DATA_DIR + an empty-but-present schedule.json, so neither the
 * Boss's live queue nor the bundled public/schedule/schedule.json can be read or
 * written. QUALITY_GATE=0 keeps an LLM judge out of a unit proof.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aigen-draft-proof-'));
process.env.AIGEN_DATA_DIR = SANDBOX;
// Pre-seed an empty schedule so readSchedule() never falls back to the BUNDLED
// queue - otherwise runDue() would try to publish every real customer post that is
// already overdue, which is precisely the real-world damage this proof must avoid.
fs.writeFileSync(path.join(SANDBOX, 'schedule.json'), '[]', 'utf8');
process.env.QUALITY_GATE = '0';
delete process.env.DATABASE_URL;
process.env.NODE_ENV = process.env.NODE_ENV || 'test';

const DRAFT = {
  id: 'draft-proof-1',
  kind: 'marketing',
  topic: 'PROOF',
  message: 'PROOF ONLY - sandbox message that must never reach a real platform.',
  platforms: ['linkedin'],
  scheduledAt: new Date(Date.now() - 60000).toISOString(),
  note: '',
  specs: '',
  status: 'awaiting-image',
  imageUrl: '',
  videoUrl: '',
  createdAt: new Date().toISOString(),
  approvedAt: '',
};
// Written BEFORE any prime(): prime() caches on first call and would otherwise read
// the bundled boss-inbox-seed.json (3 real Boss drafts) and keep that cache for the
// rest of the run. That was measured, not assumed - the first run of this proof
// reported 3 drafts where 1 was seeded.
fs.writeFileSync(path.join(SANDBOX, 'boss-inbox.json'), JSON.stringify([DRAFT], null, 2), 'utf8');

let passed = 0;
let failed = 0;
function check(label, actual, expected) {
  const ok = actual === expected;
  ok ? passed++ : failed++;
  console.log(`  ${ok ? 'v' : 'x'} ${label}${ok ? '' : `  expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`}`);
}
function note(label, value) {
  console.log(`    - ${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
}
// Comments are stripped before the source assertions because this file's own
// rationale QUOTES the old bug - "this used to write `status: 'published'`" - so a
// naive grep matches the explanation of the defect and fails the proof. That was
// measured on the first run of this script.
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const { primeInbox, flushInbox, readInbox, approveDraft, reopenDraft, updateDraftMedia } = await import('../src/lib/bossInbox.js');
const { primeSchedule, flushSchedule, readSchedule, runDue } = await import('../src/lib/schedule.js');
const { publishingBlockedReason } = await import('../src/lib/platformAvailability.js');

console.log(`sandbox: ${SANDBOX}`);

console.log('\n=== precondition: the target platform genuinely cannot publish ===');
const reason = publishingBlockedReason('linkedin');
check('linkedin is blocked for publishing', Boolean(reason), true);
note('block reason', reason);

console.log('\n=== seed one draft awaiting the Boss image ===');
await primeInbox();
await primeSchedule();
check('one draft is awaiting', readInbox().filter((d) => d.status === 'awaiting-image').length, 1);

console.log('\n=== image and video attachments persist before approval ===');
const attached = updateDraftMedia(DRAFT.id, { imageUrl: '/uploads/proof-image.jpg', videoUrl: '/uploads/proof-video.mp4' });
check('media attachment is saved without approving', attached?.status, 'awaiting-image');
await flushInbox();
const reloadedDraft = JSON.parse(fs.readFileSync(path.join(SANDBOX, 'boss-inbox.json'), 'utf8')).find((d) => d.id === DRAFT.id);
check('image survives reload', reloadedDraft?.imageUrl, '/uploads/proof-image.jpg');
check('video survives reload', reloadedDraft?.videoUrl, '/uploads/proof-video.mp4');

console.log('\n=== THE FABRICATION: approving must NOT claim a publish ===');
const entry = approveDraft(DRAFT.id, { immediate: true, bossOverride: { acknowledged: true, reason: 'Verified proof override' } });
check('approveDraft returned an entry', Boolean(entry), true);
check('the entry is NOT marked published', entry.status, 'pending');
check('the entry is due now', new Date(entry.scheduledFor).getTime() <= Date.now() + 1000, true);
check('approval uses the persisted image', entry.imageUrl, '/uploads/proof-image.jpg');
check('approval uses the persisted video', entry.videoUrl, '/uploads/proof-video.mp4');
check('explicit override is carried on the owner-approved schedule entry', entry.bossOverride?.reason, 'Verified proof override');

const onDisk = JSON.parse(fs.readFileSync(path.join(SANDBOX, 'schedule.json'), 'utf8'));
check('nothing in the queue claims to be published',
  onDisk.filter((s) => s.status === 'published').length, 0);
check('the Boss draft is marked approved', readInbox().find((d) => d.id === DRAFT.id).status, 'approved');

console.log('\n=== the draft cannot be approved twice ===');
check('a second approve finds nothing open', approveDraft(DRAFT.id, { imageUrl: '/uploads/proof-image.jpg' }), null);

console.log('\n=== THE REAL PUBLISH ATTEMPT: it must fail honestly ===');
await flushInbox();
await flushSchedule();
const tick = await runDue();
note('runDue processed', tick.processed);
const after = readSchedule().find((s) => s.id === entry.id);
check('the entry exists in the queue', Boolean(after), true);
check('it is NOT reported as published', after?.status === 'published', false);
check('its status is error', after?.status, 'error');
check('per-platform results were recorded', after?.platformResults?.length === 1, true);
check('the failure names the platform', after?.platformResults?.[0]?.platform, 'linkedin');
check('the failure carries a reason', String(after?.platformResults?.[0]?.error || '').length > 10, true);
check('the entry error is populated', String(after?.error || '').length > 10, true);
note('error', after?.error);

// With the old bug these fields are null and every check above has already
// reported the failure; stopping here keeps the rest of the proof readable
// instead of burying four more failures under one TypeError.
if (!Array.isArray(after?.platformResults)) {
  console.log('\n=== a failed post must leave the Boss work to do, not delete it ===');
  console.log('    - SKIPPED: runDue never attempted the post, so the rest of the flow has nothing to assert.');
  fs.rmSync(SANDBOX, { recursive: true, force: true });
  console.log(`\nDRAFT PUBLISH PROOF FAILED - ${passed} passed, ${failed} failed`);
  process.exit(1);
}

console.log('\n=== a failed post must leave the Boss work to do, not delete it ===');
const reopened = reopenDraft(DRAFT.id, after.error);
check('the draft is back in the queue', reopened?.status, 'awaiting-image');
check('the reason is attached for the Boss', String(reopened.lastPublishError || '').length > 10, true);
await flushInbox();

console.log('\n=== nothing in the queue claims success after the whole flow ===');
const finalQueue = JSON.parse(fs.readFileSync(path.join(SANDBOX, 'schedule.json'), 'utf8'));
check('zero published entries in the final queue',
  finalQueue.filter((s) => s.status === 'published').length, 0);
check('the Boss draft is awaiting again',
  readInbox().filter((d) => d.status === 'awaiting-image').length, 1);

console.log('\n=== source contract: the panel and route cannot regress silently ===');
const route = fs.readFileSync('src/app/api/boss-inbox/route.js', 'utf8');
const panel = fs.readFileSync('src/components/studio/panels/OwnerPortalPanel.js', 'utf8');
const inbox = fs.readFileSync('src/lib/bossInbox.js', 'utf8');

check('the route imports runDue', /import\s*\{[^}]*\brunDue\b[^}]*\}\s*from\s*'@\/lib\/schedule'/.test(route), true);
check('the route awaits runDue on immediate', /body\.immediate[\s\S]{0,400}await runDue\(\)/.test(route), true);
check('the route does not derive success from the entry it just created',
  /scheduled:\s*entry,/.test(route), false);
check('bossInbox never writes a published status',
  /status:\s*['"]published['"]/.test(stripComments(inbox)), false);
check('the panel filters the queue to drafts awaiting an image',
  /marketingDrafts\?\.drafts[\s\S]{0,120}filter\(\s*\(d\)\s*=>\s*d\.status\s*===\s*'awaiting-image'\s*\)/.test(panel), true);
// The original crash: setDrafts() does not exist in this component.
check('the panel declares no setDrafts state setter', /const\s*\[\s*drafts\s*,\s*setDrafts\s*\]\s*=/.test(panel), false);
check('the panel does not call setDrafts', /setDrafts\(/.test(panel), false);
check('the panel reports the per-platform outcome', /platformResults/.test(panel), true);
check('the panel surfaces lastPublishError', /lastPublishError/.test(panel), true);
check('ownerPortal passes lastPublishError to the panel',
  /lastPublishError:\s*d\.lastPublishError\s*\|\|\s*''/.test(fs.readFileSync('src/lib/ownerPortal.js', 'utf8')), true);

fs.rmSync(SANDBOX, { recursive: true, force: true });

console.log(`\n${failed === 0 ? 'DRAFT PUBLISH PROOF PASSED' : 'DRAFT PUBLISH PROOF FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);