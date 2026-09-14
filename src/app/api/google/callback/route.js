import { NextResponse } from 'next/server';
import { exchangeAuthCode } from '@/lib/google';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code') || '';
  const error = url.searchParams.get('error') || '';
  if (error) {
    return NextResponse.redirect(`/?google=error&msg=${encodeURIComponent(`Google auth declined: ${error}`)}`);
  }
  if (!code) return NextResponse.redirect('/?google=error&msg=' + encodeURIComponent('No auth code returned by Google.'));
  try {
    await exchangeAuthCode(code);
    return NextResponse.redirect('/?google=connected');
  } catch (err) {
    return NextResponse.redirect(`/?google=error&msg=${encodeURIComponent(err.message)}`);
  }
}
