import { NextResponse } from 'next/server';
import { installOllama, installComfyModel, listInstalls, getInstall } from '@/lib/installJobs';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { source, name, url, folder } = body;
  if (!name) return NextResponse.json({ error: 'Missing name.' }, { status: 400 });

  try {
    if (source === 'comfy') {
      if (!url) return NextResponse.json({ error: 'A download URL is required for ComfyUI models.' }, { status: 400 });
      const { id } = await installComfyModel({ name, url, folder });
      return NextResponse.json({ installId: id });
    }
    const { id } = await installOllama(name);
    return NextResponse.json({ installId: id });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(request) {
  const installId = new URL(request.url).searchParams.get('installId');
  if (installId) {
    const job = getInstall(installId);
    if (!job) return NextResponse.json({ error: 'Install not found' }, { status: 404 });
    return NextResponse.json(job);
  }
  return NextResponse.json({ installs: listInstalls() });
}
