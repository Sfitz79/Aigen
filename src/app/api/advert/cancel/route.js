import { NextResponse } from 'next/server';
import { cancelAdvertJob } from '@/lib/advertJobs';
import { requireAuth } from '@/lib/apiUtils';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const { jobId } = await request.json().catch(() => ({}));
  if (!jobId) return NextResponse.json({ error: 'Missing jobId' }, { status: 400 });
  cancelAdvertJob(jobId);
  return NextResponse.json({ ok: true });
}
