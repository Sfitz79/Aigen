import { NextResponse } from 'next/server';
import { facebookConsentUrl, xConsentUrl, tiktokConsentUrl, tiktokPendingHandshake, threadsConsentUrl, redditConsentUrl, linkedinConsentUrl, socialAuthStatus } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

export const TIKTOK_HANDSHAKE_COOKIE = 'tt_handshake';

const PROVIDERS = {
  facebook: (request) => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.facebook) throw new Error('Facebook app credentials not configured (Settings → Social).');
    const redirectUri = redirectUris.facebook;
    return { url: facebookConsentUrl({ redirectUri,shopping:new URL(request.url).searchParams.get('shopping')==='1',complaints:new URL(request.url).searchParams.get('complaints')==='1' }), redirectUri };
  },
  x: () => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.x) throw new Error('X app credentials not configured (Settings → Social).');
    return { url: xConsentUrl(), redirectUri: redirectUris.x };
  },
  tiktok: () => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.tiktok) throw new Error('TikTok app credentials not configured (Settings → Social).');
    const { state, pkceVerifier } = tiktokPendingHandshake();
    return { url: tiktokConsentUrl(), redirectUri: redirectUris.tiktok, handshake: state && pkceVerifier ? { state, pkceVerifier } : null };
  },
  threads: () => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.threads) throw new Error('Threads app credentials not configured — add the Threads product to your Meta app (Facebook/Instagram app credentials power Threads) or set THREADS_APP_ID/THREADS_APP_SECRET (Settings → Social).');
    const redirectUri = redirectUris.threads;
    return { url: threadsConsentUrl({ redirectUri }), redirectUri };
  },
  reddit: (request) => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.reddit) throw new Error('Reddit app credentials not configured — create a "web app" at reddit.com/prefs/apps and set REDDIT_CLIENT_ID/REDDIT_CLIENT_SECRET (Settings → Social).');
    const redirectUri = redirectUris.reddit;
    return { url: redditConsentUrl({ redirectUri }), redirectUri };
  },
  linkedin: () => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.linkedin) throw new Error('LinkedIn app credentials not configured — set LINKEDIN_CLIENT_ID/LINKEDIN_CLIENT_SECRET (Settings → Social).');
    const redirectUri = redirectUris.linkedin;
    return { url: linkedinConsentUrl({ redirectUri }), redirectUri };
  },
};

export async function GET(request, { params }) {
  const { provider } = await params;
  const fn = PROVIDERS[provider];
  if (!fn) return NextResponse.json({ error: `Unknown provider "${provider}".` }, { status: 400 });
  try {
    const { url, handshake } = fn(request);
    const res = NextResponse.redirect(url);
    if (provider === 'tiktok' && handshake) {
      // Persist the PKCE verifier in a short-lived cookie so the callback can
      // complete the exchange even if the consent -> callback hops land on
      // different serverless instances (Vercel /tmp is per-instance).
      res.cookies.set(TIKTOK_HANDSHAKE_COOKIE, JSON.stringify(handshake), {
        httpOnly: true,
        sameSite: 'lax',
        secure: request.nextUrl.protocol === 'https:',
        path: '/',
        maxAge: 10 * 60,
      });
    }
    return res;
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
