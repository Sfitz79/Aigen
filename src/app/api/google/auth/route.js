import { NextResponse } from 'next/server';
import { authConsentUrl, googleStatus } from '@/lib/google';

export const dynamic = 'force-dynamic';

export async function GET() {
  const st = googleStatus();
  if (st.hasServiceAccount) {
    return NextResponse.json({ error: 'A service account is configured — OAuth connect is not needed. Remove the service account JSON to switch.' }, { status: 400 });
  }
  if (!st.hasClientId || !st.hasClientSecret) {
    return NextResponse.json({ error: 'Add your Google OAuth client ID and secret in Settings → Google first.' }, { status: 400 });
  }
  return NextResponse.redirect(authConsentUrl());
}
