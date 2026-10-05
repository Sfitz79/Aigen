import { NextResponse } from 'next/server';
import { tiktokCreatorInfo } from '@/lib/social';
import { normaliseCreatorInfo, creatorInfoFailure } from '@/lib/tiktokPublishRules';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const info = await tiktokCreatorInfo();
    return NextResponse.json(normaliseCreatorInfo(info));
  } catch (err) {
    const msg = String(err?.message || err);
    const isConfig = /not configured|access token|unauthenticated/i.test(msg);
    const failure = creatorInfoFailure(msg, isConfig ? 401 : 500);
    return NextResponse.json(failure, { status: isConfig ? 401 : 500 });
  }
}
