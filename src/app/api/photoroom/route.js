import { NextResponse } from 'next/server';
import { removeBackground, editImageV2, hasPhotoroomKey } from '@/lib/photoroom';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ configured: hasPhotoroomKey() });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { op = 'remove-bg', imageUrl, params } = body;
  if (!imageUrl) return NextResponse.json({ error: 'imageUrl is required.' }, { status: 400 });
  try {
    if (!hasPhotoroomKey()) {
      return NextResponse.json(
        { error: 'Set PHOTOROOM_API_KEY in .env.local to enable accurate build mockups.' },
        { status: 400 }
      );
    }
    const result = op === 'edit' ? await editImageV2(imageUrl, params || {}) : await removeBackground(imageUrl);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 502 });
  }
}
