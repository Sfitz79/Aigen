import { NextResponse } from 'next/server';
import { createAdvertJob, runAdvertPipeline } from '@/lib/advertJobs';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const body = await request.json().catch(() => ({}));
  const input = {
    prompt: body.prompt || '',
    script: body.script || '',
    videoPrompt: body.videoPrompt || body.prompt || '',
    music: !!body.music,
    musicPrompt: body.musicPrompt || '',
    musicDuration: Number(body.musicDuration) || 10,
    voice: body.voice || '',
    ttsProvider: body.ttsProvider || '',
    size: body.size || '832x480',
    length: Number(body.length) || 33,
    steps: Number(body.steps) || 25,
    narrationVolume: body.narrationVolume === undefined || body.narrationVolume === '' ? 1.0 : Number(body.narrationVolume),
    musicVolume: body.musicVolume === undefined || body.musicVolume === '' ? 0.35 : Number(body.musicVolume),
    videoCkpt: body.videoCkpt || null,
    audioCkpt: body.audioCkpt || null,
    referenceImage: body.referenceImage || '',
    referenceBuildId: body.referenceBuildId || '',
  };
  if (!input.prompt && !input.script) {
    return NextResponse.json({ error: 'A topic or script is required.' }, { status: 400 });
  }

  const job = createAdvertJob();
  runAdvertPipeline(job, input);
  return NextResponse.json({ jobId: job.id });
}
