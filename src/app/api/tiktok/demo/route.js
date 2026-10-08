import { NextResponse } from 'next/server';
import path from 'node:path';
import fs from 'node:fs';
import { tiktokPublish, tiktokCheckStatus } from '@/lib/social';
import { getSocialToken } from '@/lib/socialAuth';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pickDemoVideo() {
  const dir = path.join(process.cwd(), 'public', 'generated');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.mp4'));
  } catch {
    return null;
  }
  files.sort((a, b) => {
    const aAd = a.startsWith('advert-') ? 0 : 1;
    const bAd = b.startsWith('advert-') ? 0 : 1;
    return aAd - bAd || b.localeCompare(a);
  });
  return files.length ? path.join(dir, files[0]) : null;
}

export async function POST(request) {
  // Same defect as tiktok/status, measured 2026-10-08: `requireAuth()` with no
  // argument fails closed by design, so this was permanently 401 while
  // AUTH_PASSWORD was set. `request` was in scope and unused.
  const authError = await requireAuth(request);
  if (authError) return authError;

  const body = await request.json().catch(() => ({}));

  // 1. Confirm we have a usable token
  let token = '';
  try {
    token = (await getSocialToken('tiktok')).token || '';
  } catch (e) {
    token = '';
  }
  if (!token) {
    return NextResponse.json(
      {
        ok: false,
        stage: 'connect',
        message: 'TikTok is not connected. Complete the OAuth "TikTok Connect" flow in Settings → Social first.',
      },
      { status: 400 },
    );
  }

  // 2. Pick the demo video (or one supplied by the caller)
  const videoPath = body.videoPath ? path.resolve(body.videoPath) : pickDemoVideo();
  if (!videoPath || !fs.existsSync(videoPath)) {
    return NextResponse.json({ ok: false, stage: 'input', error: 'Demo video not found.' }, { status: 400 });
  }

  const caption = body.caption || [
    'PCTechGuyOnline — Custom PC build demo. Built for gamers, powered by precision.',
    '#custompc #pcgaming #pctechguyonline #tech #buildlog',
  ].join('\n\n');

  // 3. Publish (SELF_ONLY by default so we don't spam the public feed)
  let publishId;
  try {
    const res = await tiktokPublish({
      videoPath,
      caption,
      title: body.title || 'Custom PC Build Demo by PCTechGuyOnline',
      privacyLevel: body.privacyLevel || 'SELF_ONLY',
      isAigc: body.isAigc !== false,
    });
    publishId = res.publishId;
  } catch (err) {
    return NextResponse.json({ ok: false, stage: 'publish', error: err.message }, { status: 500 });
  }

  // 4. Poll status
  const timeoutMs = (body.timeoutMs || 60) * 1000;
  const deadline = Date.now() + Math.min(timeoutMs, 5 * 60 * 1000);
  let lastStatus = {};
  while (Date.now() < deadline) {
    await sleep(4000);
    try {
      const status = await tiktokCheckStatus(publishId);
      lastStatus = status;
      if (status.status === 'PUBLISH_COMPLETE' || status.status === 'FAILED') break;
    } catch (e) {
      lastStatus = { status: 'poll-error', message: e.message };
    }
  }

  return NextResponse.json({
    ok: lastStatus.status === 'PUBLISH_COMPLETE',
    stages: ['connect:ok', 'publish:ok', 'status'],
    publishId,
    status: lastStatus.status || 'timeout',
    failReason: lastStatus.fail_reason || null,
    videoPath,
    caption: caption.slice(0, 200),
  });
}
