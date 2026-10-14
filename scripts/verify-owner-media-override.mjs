#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aigen-owner-media-'));
process.env.AIGEN_DATA_DIR = SANDBOX;
process.env.AUTH_PASSWORD = 'owner-media-proof-secret';
process.env.QUALITY_GATE = '0';
delete process.env.DATABASE_URL;
process.env.NODE_ENV = 'test';

const draft = {
  id: 'owner-media-proof',
  kind: 'marketing',
  topic: 'Media persistence proof',
  message: 'Sandbox proof only.',
  platforms: ['linkedin'],
  scheduledAt: new Date(Date.now() + 3600000).toISOString(),
  status: 'awaiting-image',
  imageUrl: '',
  videoUrl: '',
  createdAt: new Date().toISOString(),
};
fs.writeFileSync(path.join(SANDBOX, 'boss-inbox.json'), JSON.stringify([draft], null, 2));
fs.writeFileSync(path.join(SANDBOX, 'schedule.json'), '[]');

let failures = 0;
const check = (label, condition) => {
  console.log(`  ${condition ? 'PASS' : 'FAIL'} ${label}`);
  if (!condition) failures++;
};

const { primeInbox, flushInbox, readInbox, updateDraftMedia, approveDraft } = await import('../src/lib/bossInbox.js');
const { createSignedMediaUrl, verifySignedMedia } = await import('../src/lib/mediaLinks.js');
const { isSignedPrivateMediaUrl } = await import('../src/lib/mediaUrl.js');
await primeInbox();

console.log('=== signed private upload media ===');
const blobUrl = 'https://proof.private.blob.vercel-storage.com/images/owner-proof.jpg';
const signed = await createSignedMediaUrl({
  pathname: blobUrl,
  origin: 'https://studio.example',
  route: '/api/public/upload-media',
  authPassword: process.env.AUTH_PASSWORD,
});
check('signed upload URL is created', signed.ok === true);
check('signed upload URL validates', await isSignedPrivateMediaUrl(signed.url));
const parsed = new URL(signed.url);
const verified = await verifySignedMedia({
  pathname: parsed.searchParams.get('p'),
  expiresAt: parsed.searchParams.get('exp'),
  sig: parsed.searchParams.get('sig'),
  authPassword: process.env.AUTH_PASSWORD,
});
check('valid signature verifies its exact private blob path', verified.ok && verified.pathname === blobUrl);
check('unsigned upload media is rejected', !(await isSignedPrivateMediaUrl('https://studio.example/api/public/upload-media?p=https%3A%2F%2Fproof.private.blob.vercel-storage.com%2Fimages%2Fowner-proof.jpg')));

console.log('\n=== attach-only persists image and video before approval ===');
const attached = updateDraftMedia(draft.id, {
  imageUrl: signed.url,
  videoUrl: '/generated/proof-video.mp4',
  imageBlobUrl: blobUrl,
});
check('draft remains awaiting approval', attached.status === 'awaiting-image');
await flushInbox();
const restored = JSON.parse(fs.readFileSync(path.join(SANDBOX, 'boss-inbox.json'), 'utf8'))[0];
check('image URL and private Blob reference survive reload', restored.imageUrl === signed.url && restored.imageBlobUrl === blobUrl);
check('video URL survives reload', restored.videoUrl === '/generated/proof-video.mp4');

console.log('\n=== only explicit owner approval carries the override ===');
const entry = approveDraft(draft.id, {
  immediate: true,
  bossOverride: { acknowledged: true, reason: 'Reviewed the gate findings.' },
});
check('persisted image is used by approval', entry.imageUrl === signed.url);
check('persisted video is used by approval', entry.videoUrl === '/generated/proof-video.mp4');
check('private Blob path is carried forward for scheduled link renewal', entry.imageBlobUrl === blobUrl);
check('override acknowledgement and reason are persisted', entry.bossOverride?.acknowledged === true && entry.bossOverride.reason === 'Reviewed the gate findings.');

console.log('\n=== source contracts for authenticated UI/API and video support ===');
const route = fs.readFileSync('src/app/api/boss-inbox/route.js', 'utf8');
const upload = fs.readFileSync('src/app/api/upload/route.js', 'utf8');
const blobUpload = fs.readFileSync('src/app/api/upload/blob/route.js', 'utf8');
const uploadFinalize = fs.readFileSync('src/app/api/upload/finalize/route.js', 'utf8');
const publicMedia = fs.readFileSync('src/app/api/public/upload-media/route.js', 'utf8');
const panel = fs.readFileSync('src/components/studio/panels/OwnerPortalPanel.js', 'utf8');
const portalRoute = fs.readFileSync('src/app/api/owner-portal/route.js', 'utf8');
check('draft API has explicit authentication', /requireAuth\(request\)/.test(route));
check('media attachment has an attach-only persistence operation', /body\.attachOnly === true/.test(route) && /updateDraftMedia/.test(route));
check('serverless uploads use private Blob storage and signed links', /putMedia/.test(upload) && /createSignedMediaUrl/.test(upload));
check('large Vercel uploads use authenticated client-direct private Blob tokens', /handleUpload/.test(blobUpload) && /requireAuth\(request\)/.test(blobUpload) && /access:\s*'private'/.test(panel));
check('direct upload token restricts media path, MIME types, size and expiry', /isAllowedOwnerPath/.test(blobUpload) && /allowedContentTypes:\s*pathname\.startsWith\('images\/'\) \? IMAGE_TYPES : VIDEO_TYPES/.test(blobUpload) && /maximumSizeInBytes:\s*MAX_SIZE/.test(blobUpload) && /validUntil:/.test(blobUpload) && /IMAGE_EXTENSIONS/.test(blobUpload) && /VIDEO_EXTENSIONS/.test(blobUpload));
check('OIDC-only deployments retain a size-limited server upload fallback', /MAX_SERVERLESS_UPLOAD_SIZE = 4 \* 1024 \* 1024/.test(upload) && /serverUploadMax: directUpload \? MAX_SIZE : MAX_SERVERLESS_UPLOAD_SIZE/.test(upload) && /file\.size > capability\.serverUploadMax/.test(panel));
check('direct upload finalization verifies private Blob metadata before signing', /head\(url/.test(uploadFinalize) && /metadata\.size > MAX_SIZE/.test(uploadFinalize) && /createSignedMediaUrl/.test(uploadFinalize));
check('Owner Portal uses client-direct uploads on configured Vercel deployments', /@vercel\/blob\/client/.test(panel) && /\/api\/upload\/finalize/.test(panel) && /20 \* 1024 \* 1024/.test(panel));
check('public media route verifies signed access and supports byte ranges', /verifySignedMedia/.test(publicMedia) && /content-range/.test(publicMedia));
check('Owner Portal accepts video uploads and renders video previews', /video\/mp4/.test(panel) && /<video src=\{chosenVideo\}/.test(panel));
check('Owner Portal reload refreshes expiring signed media links', /refreshDraftMedia|createSignedMediaUrl/.test(portalRoute));
check('scheduler renews private media links when the post becomes due', /imageBlobUrl|videoBlobUrl/.test(fs.readFileSync('src/lib/schedule.js', 'utf8')) && /route:\s*'\/api\/public\/upload-media'/.test(fs.readFileSync('src/lib/schedule.js', 'utf8')));
check('approval and queue accept either image or video', /if \(!attachedImage && !attachedVideo\)/.test(fs.readFileSync('src/lib/bossInbox.js', 'utf8')));

fs.rmSync(SANDBOX, { recursive: true, force: true });
console.log(`\n${failures ? `OWNER MEDIA PROOF FAILED (${failures})` : 'OWNER MEDIA PROOF PASSED'}`);
process.exitCode = failures ? 1 : 0;
