import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { facebookExchange, xExchange, linkedinExchange, tiktokExchange, threadsExchange, redditExchange, consumeLoginRequest, isSocialLoginAllowed } from '@/lib/socialAuth';
import { makeToken, SESSION_COOKIE, SESSION_TTL_MS } from '@/lib/auth';
import { CONFIG, dataDir } from '@/lib/config';
import { TIKTOK_HANDSHAKE_COOKIE } from '../route.js';

export const dynamic = 'force-dynamic';

const EXCHANGERS = {
  facebook: facebookExchange,
  x: xExchange,
  linkedin: linkedinExchange,
  tiktok: tiktokExchange,
  threads: threadsExchange,
  reddit: redditExchange,
};

function resolveBase(request, fallbackUrl) {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  if (host && !host.startsWith('0.0.0.0')) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
    const proto = request.headers.get('x-forwarded-proto') || (local ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  try {
    return new URL(CONFIG.facebookRedirectUri).origin;
  } catch {
    return fallbackUrl.origin;
  }
}

// Read the PKCE verifier cookie set by the social auth start route so a
// TikTok consent -> callback exchange survives a serverless cold hop where
// the /tmp store (per-instance) no longer holds ttPkce.
function readTikTokHandshake(request) {
  try {
    const raw = request.cookies.get(TIKTOK_HANDSHAKE_COOKIE)?.value;
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    return parsed.pkceVerifier || undefined;
  } catch {
    return undefined;
  }
}

export async function GET(request, { params }) {
  const { provider } = await params;
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const errorDescription = url.searchParams.get('error_description');

  try {
    const debugFile = path.join(dataDir(), 'oauth-debug.log');
    fs.appendFileSync(
      debugFile,
      `${new Date().toISOString()} provider=${provider} search=${url.search}${errorDescription ? ` error_description=${errorDescription}` : ''}\n`,
      'utf8',
    );
  } catch {}

  const base = resolveBase(request, url);
  const home = new URL('/', base);

  if (!EXCHANGERS[provider]) return NextResponse.redirect(`${home}?social=error&provider=${encodeURIComponent(provider)}`);

  if (error) return NextResponse.redirect(`${home}?social=error&provider=${encodeURIComponent(provider)}&detail=${encodeURIComponent(error)}`);
  if (!code) return NextResponse.redirect(`${home}?social=error&provider=${encodeURIComponent(provider)}&detail=missing_code`);

  try {
    const identity = await EXCHANGERS[provider](code, {
      redirectUri: `${base}/api/social/auth/${provider}/callback`,
      pkceVerifier: provider === 'tiktok' ? readTikTokHandshake(request) : undefined,
    });
    const loginReq = consumeLoginRequest(state);

    if (loginReq && loginReq.provider === provider) {
      const password = process.env.AUTH_PASSWORD;
      if (!password) {
        return NextResponse.redirect(`${base}/login?social=error&detail=${encodeURIComponent('Password auth not enabled.')}`);
      }
      if (!isSocialLoginAllowed(provider, identity)) {
        return NextResponse.redirect(
          `${base}/login?social=error&detail=${encodeURIComponent(`Your ${provider} account is not on the allow-list.`)}`,
        );
      }
      const exp = Date.now() + SESSION_TTL_MS;
      const token = await makeToken(exp, password);
      const rawNext = loginReq.next;
      const next = rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/home';
      const res = NextResponse.redirect(`${base}${next}`);
      res.cookies.set(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: url.protocol === 'https:',
        path: '/',
        expires: new Date(exp),
      });
      return res;
    }

    return NextResponse.redirect(`${home}?social=connected&provider=${encodeURIComponent(provider)}`);
  } catch (err) {
    try {
      fs.appendFileSync(
        path.join(dataDir(), 'oauth-debug.log'),
        `${new Date().toISOString()} provider=${provider} exchange_error=${err?.message || String(err)}\n`,
        'utf8',
      );
    } catch {}
    return NextResponse.redirect(`${home}?social=error&provider=${encodeURIComponent(provider)}&detail=${encodeURIComponent(err.message)}`);
  }
}
