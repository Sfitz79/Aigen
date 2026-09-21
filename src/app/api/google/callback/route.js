import { NextResponse } from 'next/server';
import { exchangeAuthCode } from '@/lib/google';

export const dynamic = 'force-dynamic';

function resolveBase(request, fallback) {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  if (host && !host.startsWith('0.0.0.0')) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
    const proto = request.headers.get('x-forwarded-proto') || (local ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  return fallback;
}

export async function GET(request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code') || '';
  const error = url.searchParams.get('error') || '';
  const base = resolveBase(request, url.origin);
  if (error) {
    return NextResponse.redirect(`${base}/?google=error&msg=${encodeURIComponent(`Google auth declined: ${error}`)}`);
  }
  if (!code) return NextResponse.redirect(`${base}/?google=error&msg=` + encodeURIComponent('No auth code returned by Google.'));
  try {
    await exchangeAuthCode(code);
    return NextResponse.redirect(`${base}/?google=connected`);
  } catch (err) {
    return NextResponse.redirect(`${base}/?google=error&msg=${encodeURIComponent(err.message)}`);
  }
}
