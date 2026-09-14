import { NextResponse } from 'next/server';
import { generateSocialMetadata, formatPostForPlatform, PLATFORM_LIMITS } from '@/lib/socialMeta';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const { subject, script, platforms = ['tiktok', 'youtube', 'instagram'] } = await request.json();
    if (!subject) return NextResponse.json({ error: 'A video subject is required.' }, { status: 400 });

    const metadata = await generateSocialMetadata(subject, script, { platforms });

    const formatted = {};
    for (const p of platforms) {
      formatted[p] = formatPostForPlatform(metadata, p);
    }

    return NextResponse.json({ metadata, formatted, limits: PLATFORM_LIMITS });
  } catch (error) {
    return NextResponse.json({ error: `Social metadata generation failed: ${error.message}` }, { status: 500 });
  }
}
