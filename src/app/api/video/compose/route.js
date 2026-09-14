import { NextResponse } from 'next/server';
import { composeVideo, generateAdvertVideo, listGeneratedVideos, getVideoSettings } from '@/lib/videoPipeline';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const {
      clips = [],
      narrationPath,
      script,
      bgmPath,
      bgmVolume = 0.15,
      width = 1920,
      height = 1080,
      subtitleOptions = {},
      mode = 'compose',
    } = body;

    if (!clips.length && !narrationPath) {
      return NextResponse.json({ error: 'Provide at least clips or a narration audio path.' }, { status: 400 });
    }

    let result;
    if (mode === 'advert') {
      result = await generateAdvertVideo({
        script,
        subject: body.subject || '',
        clips,
        narrationPath,
        bgmPath,
        bgmVolume,
        outputWidth: width,
        outputHeight: height,
        subtitleOptions,
      });
    } else {
      result = await composeVideo({
        clips,
        narrationPath,
        subtitleText: script,
        bgmPath,
        bgmVolume,
        outputWidth: width,
        outputHeight: height,
        subtitleOptions,
      });
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: `Video composition failed: ${error.message}` }, { status: 500 });
  }
}

export async function GET() {
  try {
    const videos = listGeneratedVideos();
    const settings = getVideoSettings();
    return NextResponse.json({ videos, settings });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
