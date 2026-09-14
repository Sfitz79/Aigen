import { NextResponse } from 'next/server';
import { uploadVideoToSocial, checkUploadStatus } from '@/lib/publisher';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const { videoPath, title, description, platforms = ['tiktok', 'youtube', 'instagram'], privacy = 'public' } = await request.json();
    if (!videoPath) return NextResponse.json({ error: 'A video file path is required.' }, { status: 400 });

    const result = await uploadVideoToSocial({ videoPath, title, description, platforms, privacy });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(request) {
  const url = new URL(request.url);
  const requestId = url.searchParams.get('requestId');
  if (!requestId) return NextResponse.json({ error: 'A request ID is required.' }, { status: 400 });

  try {
    const status = await checkUploadStatus(requestId);
    return NextResponse.json(status);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
