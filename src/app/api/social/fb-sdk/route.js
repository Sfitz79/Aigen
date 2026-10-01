import { NextResponse } from 'next/server';
import { facebookSdkImport } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/fb-sdk
 * Body: { accessToken } — the authResponse.accessToken returned by the
 * Facebook Login for the Web JS SDK (window.FB.login).
 *
 * Validates + exchanges it server-side (client secret never leaves the
 * server), stores the same token shape as the OAuth redirect flow, and
 * returns the resolved identity so the Social panel can reflect it.
 */
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { accessToken } = body || {};
  if (!accessToken || typeof accessToken !== 'string') {
    return NextResponse.json({ ok: false, error: 'Missing accessToken.' }, { status: 400 });
  }
  try {
    const identity = await facebookSdkImport(accessToken);
    return NextResponse.json({ ok: true, ...identity });
  } catch (err) {
    return NextResponse.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
  }
}