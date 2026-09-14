import { NextResponse } from 'next/server';
import { getVideoSettings, listGeneratedVideos } from '@/lib/videoPipeline';
import { getFootageSettings } from '@/lib/footage';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const video = getVideoSettings();
    const footage = getFootageSettings();
    const videos = listGeneratedVideos();

    return NextResponse.json({
      video,
      footage,
      generatedCount: videos.length,
      recentVideos: videos.slice(0, 5),
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
