import { NextResponse } from 'next/server';
import { tiktokCreatorInfo } from '@/lib/social';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const info = await tiktokCreatorInfo();
    return NextResponse.json({ ok: true, ...info });
  } catch (err) {
    const msg = String(err?.message || err);
    const isConfig = /not configured|access token/i.test(msg);
    return NextResponse.json({ ok: false, error: msg }, { status: isConfig ? 400 : 500 });
  }
}
