import { NextResponse } from 'next/server';
import { makeToken, SESSION_COOKIE, SESSION_TTL_MS } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const password = process.env.AUTH_PASSWORD;
  if (!password) return NextResponse.json({ error: 'Password login is not enabled.' }, { status: 403 });

  const { password: submitted } = await request.json().catch(() => ({}));
  if (!submitted || submitted !== password) {
    return NextResponse.json({ error: 'Incorrect password.' }, { status: 401 });
  }

  const exp = Date.now() + SESSION_TTL_MS;
  const token = await makeToken(exp, password);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: request.nextUrl.protocol === 'https:',
    path: '/',
    expires: new Date(exp),
  });
  return res;
}
