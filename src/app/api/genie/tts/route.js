import { NextResponse } from 'next/server';
import { readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { synthKokoro, synthFish, ttsProvider } from '@/lib/tts';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const content = String(body.text || '')
      .replace(/[#*`>\[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!content) return NextResponse.json({ error: 'Text is required.' }, { status: 400 });
    if (content.length > 2000) return NextResponse.json({ error: 'Text is too long (max 2000 characters).' }, { status: 400 });

    const provider = ttsProvider(body.provider);
    const voice = String(body.voice || '').trim();

    if (provider === 'kokoro') {
      const id = crypto.randomBytes(6).toString('hex');
      const wavPath = path.join(process.cwd(), 'public', 'generated', `genie-kokoro-${id}.wav`);
      await synthKokoro(content, { voice: voice || undefined, outPath: wavPath });
      const audio = readFileSync(wavPath);
      try { unlinkSync(wavPath); } catch {}
      return new NextResponse(audio, {
        status: 200,
        headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store', 'Content-Length': String(audio.length) },
      });
    }

    if (provider === 'fish') {
      const audio = await synthFish(content, { voice: voice || undefined, model: body.model });
      return new NextResponse(audio.buffer, {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'Content-Length': String(audio.buffer.length) },
      });
    }

    return NextResponse.json({ error: `Unknown TTS provider "${provider}" (use "kokoro" or "fish").` }, { status: 501 });
  } catch (error) {
    return NextResponse.json({ error: `TTS error: ${error.message}` }, { status: 500 });
  }
}
