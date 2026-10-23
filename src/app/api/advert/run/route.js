import { NextResponse } from 'next/server';
import { createAdvertJob, runAdvertPipeline } from '@/lib/advertJobs';
import { requireAuth } from '@/lib/apiUtils';
import { isServerless } from '@/lib/runtimeStore';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const body = await request.json().catch(() => ({}));
  const mode = body.mode === 'storyboard' ? 'storyboard' : 'quick';
  const sceneImages = Array.isArray(body.sceneImages)
    ? body.sceneImages
        .map((s) => ({ scene: Number(s?.scene) || 0, url: String(s?.url || '') }))
        .filter((s) => s.scene && s.url)
    : [];
  const input = {
    mode,
    storyboard: typeof body.storyboard === 'string' ? body.storyboard : '',
    sceneImages,
    prompt: body.prompt || '',
    script: body.script || '',
    videoPrompt: body.videoPrompt || body.prompt || '',
    music: !!body.music,
    musicPrompt: body.musicPrompt || '',
    musicDuration: Number(body.musicDuration) || 10,
    voice: body.voice || '',
    ttsProvider: body.ttsProvider || '',
    size: body.size || (mode === 'storyboard' ? '1344x768' : '832x480'),
    length: Number(body.length) || 33,
    steps: Number(body.steps) || 25,
    narrationVolume: body.narrationVolume === undefined || body.narrationVolume === '' ? 1.0 : Number(body.narrationVolume),
    musicVolume: body.musicVolume === undefined || body.musicVolume === '' ? 0.35 : Number(body.musicVolume),
    videoCkpt: body.videoCkpt || null,
    audioCkpt: body.audioCkpt || null,
    referenceImage: body.referenceImage || '',
    referenceBuildId: body.referenceBuildId || '',
  };

  if (mode === 'storyboard') {
    // Storyboard mode renders one scene at a time straight from this process and
    // writes to the local disk, so it cannot run on Vercel's ephemeral lambdas.
    if (isServerless()) {
      return NextResponse.json({ error: 'Storyboard mode needs the self-hosted render service. Use the aigen studio app, not a serverless deploy.' }, { status: 400 });
    }
    if (!input.storyboard.trim()) {
      return NextResponse.json({ error: 'Paste a storyboard first - there is nothing to render.' }, { status: 400 });
    }
  } else if (!input.prompt && !input.script) {
    return NextResponse.json({ error: 'A topic or script is required.' }, { status: 400 });
  }

  const job = createAdvertJob();
  runAdvertPipeline(job, input);
  return NextResponse.json({ jobId: job.id });
}
