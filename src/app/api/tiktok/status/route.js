import { NextResponse } from 'next/server';
import { tiktokCheckStatus } from '@/lib/social';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  const authError = await requireAuth();
  if (authError) return authError;

  const { searchParams } = new URL(req.url);
  const publishId = searchParams.get('publish_id');
  if (!publishId) return NextResponse.json({ ok: false, error: 'publish_id is required' }, { status: 400 });

  try {
    const status = await tiktokCheckStatus(publishId);
    return NextResponse.json({ ok: true, ...status });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
