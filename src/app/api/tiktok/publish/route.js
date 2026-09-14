import { NextResponse } from 'next/server';
import path from 'node:path';
import fs from 'node:fs';
import { tiktokPublish } from '@/lib/social';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authError = await requireAuth();
  if (authError) return authError;

  const body = await request.json().catch(() => ({}));
  const videoPath = body.videoPath ? path.resolve(body.videoPath) : '';
  const caption = String(body.caption || '').slice(0, 2200);
  const title = String(body.title || caption.split('\n')[0] || 'TikTok post');

  if (!videoPath || !fs.existsSync(videoPath)) {
    return NextResponse.json({ ok: false, error: 'A valid videoPath is required.' }, { status: 400 });
  }

  try {
    const res = await tiktokPublish({
      videoPath,
      caption,
      title,
      privacyLevel: body.privacyLevel || 'SELF_ONLY',
      disableDuet: !!body.disableDuet,
      disableComment: !!body.disableComment,
      disableStitch: !!body.disableStitch,
      isAigc: body.isAigc !== false,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
