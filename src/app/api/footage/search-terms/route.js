import { NextResponse } from 'next/server';
import { generateSearchTerms } from '@/lib/searchTerms';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const { script, count = 8, ordered = true } = await request.json();
    if (!script) return NextResponse.json({ error: 'A script or topic is required.' }, { status: 400 });

    const terms = await generateSearchTerms(script, { count, ordered });
    return NextResponse.json({ terms });
  } catch (error) {
    return NextResponse.json({ error: `Search term generation failed: ${error.message}` }, { status: 500 });
  }
}
