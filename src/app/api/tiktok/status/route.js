import { NextResponse } from 'next/server';
import { tiktokCheckStatus } from '@/lib/social';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  // MEASURED 2026-10-08: this called `requireAuth()` with NO argument. Per its own
  // documented contract, a call with no request can never be authenticated and fails
  // CLOSED - so with AUTH_PASSWORD set this route answered 401 on every call, forever.
  // `req` was already in scope and simply never passed. The endpoint was unreachable.
  const authError = await requireAuth(req);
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
