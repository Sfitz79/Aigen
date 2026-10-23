import { NextResponse } from 'next/server';
import { getAdvertJob } from '@/lib/advertJobs';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const jobId = new URL(request.url).searchParams.get('jobId');
  const job = jobId ? getAdvertJob(jobId) : null;
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  return NextResponse.json({
    id: job.id,
    stage: job.stage,
    stageStatus: job.stageStatus,
    stages: job.stages,
    progress: job.progress,
    error: job.error,
    warnings: job.warnings || [],
    script: job.script || '',
    result: job.result,
    createdAt: job.createdAt,
  });
}
