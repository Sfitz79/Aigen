import { NextResponse } from 'next/server';
import path from 'node:path';
import crypto from 'node:crypto';
import { synthText, ttsProvider } from '@/lib/tts';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const content = String(body.text || '').trim();
    if (!content) return NextResponse.json({ error: 'Text is required.' }, { status: 400 });
    if (content.length > 2000) return NextResponse.json({ error: 'Text is too long (max 2000 characters).' }, { status: 400 });

    const provider = ttsProvider(body.provider);
    const ext = provider === 'fish' ? 'mp3' : 'wav';
    const outDir = path.join(process.cwd(), 'public', 'generated');
    const id = crypto.randomBytes(6).toString('hex');
    const outPath = path.join(outDir, `tts-${id}.${ext}`);

    await synthText(content, { provider, voice: body.voice, model: body.model, outPath });
    return NextResponse.json({ url: `/generated/tts-${id}.${ext}`, provider, voice: body.voice || '' });
  } catch (error) {
    return NextResponse.json({ error: `TTS error: ${error.message}` }, { status: 500 });
  }
}
