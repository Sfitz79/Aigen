import { NextResponse } from 'next/server';
import { pipelineStatus, pushPublishEvent, distributePost } from '@/lib/socialPipeline';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ ok: true, pipeline: pipelineStatus() });
}

export async function POST(request) {
  // MANUAL test: POST {"message":"Test","platforms":["facebook"]} to run the
  // content-distribution pipeline (Matomo + Listmonk + Mixpost direct paths,
  // and the Activepieces webhook push if configured).
  let body = {};
  try { body = await request.json(); } catch {}
  const message = String(body.message || `Test event ${new Date().toISOString()}`).slice(0, 500);
  const platforms = Array.isArray(body.platforms) ? body.platforms : ['facebook', 'instagram'];
  const imageUrl = String(body.imageUrl || '');
  const videoUrl = String(body.videoUrl || '');

  const [direct, webhook] = await Promise.allSettled([
    distributePost({ message, platforms, imageUrl, videoUrl, results: [{ platform: 'test', ok: true, id: 'test-1' }] }),
    pushPublishEvent({ message, platforms, imageUrl, videoUrl, results: [{ platform: 'test', ok: true, id: 'test-1' }] }),
  ]);

  return NextResponse.json({
    ok: (direct.status === 'fulfilled' && direct.value.ok) || (webhook.status === 'fulfilled' && webhook.value.ok),
    pipeline: pipelineStatus(),
    direct: direct.status === 'fulfilled' ? direct.value : { ok: false, error: String(direct.reason) },
    webhook: webhook.status === 'fulfilled' ? webhook.value : { ok: false, error: String(webhook.reason) },
  });
}