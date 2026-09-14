import { NextResponse } from 'next/server';
import { maybeRefreshFacebook } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const result = await maybeRefreshFacebook();
    return NextResponse.json({ ok: result.refreshed, reason: result.reason || null });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

export async function GET() {
  try {
    const result = await maybeRefreshFacebook();
    return NextResponse.json({ ok: result.refreshed, reason: result.reason || null });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
