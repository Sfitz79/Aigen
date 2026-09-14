import { NextResponse } from 'next/server';
import { facebookConsentUrl, facebookRedirectUri, xConsentUrl, linkedinConsentUrl, tiktokConsentUrl, threadsConsentUrl, threadsRedirectUri, redditConsentUrl, redditRedirectUri, socialAuthStatus } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

const PROVIDERS = {
  facebook: (request) => {
    const { appConfigured } = socialAuthStatus();
    if (!appConfigured.facebook) throw new Error('Facebook app credentials not configured (Settings → Social).');
    const redirectUri = facebookRedirectUri(request.headers.get('host') || '');
    return { url: facebookConsentUrl({ redirectUri }), redirectUri };
  },
  x: () => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.x) throw new Error('X app credentials not configured (Settings → Social).');
    return { url: xConsentUrl(), redirectUri: redirectUris.x };
  },
  linkedin: () => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.linkedin) throw new Error('LinkedIn app credentials not configured (Settings → Social).');
    return { url: linkedinConsentUrl(), redirectUri: redirectUris.linkedin };
  },
  tiktok: () => {
    const { appConfigured, redirectUris } = socialAuthStatus();
    if (!appConfigured.tiktok) throw new Error('TikTok app credentials not configured (Settings → Social).');
    return { url: tiktokConsentUrl(), redirectUri: redirectUris.tiktok };
  },
  threads: (request) => {
    const { appConfigured } = socialAuthStatus();
    if (!appConfigured.threads) throw new Error('Threads app credentials not configured — add the Threads product to your Meta app (Facebook/Instagram app credentials power Threads) or set THREADS_APP_ID/THREADS_APP_SECRET (Settings → Social).');
    const redirectUri = threadsRedirectUri(request.headers.get('host') || '');
    return { url: threadsConsentUrl({ redirectUri }), redirectUri };
  },
  reddit: (request) => {
    const { appConfigured } = socialAuthStatus();
    if (!appConfigured.reddit) throw new Error('Reddit app credentials not configured — create a "web app" at reddit.com/prefs/apps and set REDDIT_CLIENT_ID/REDDIT_CLIENT_SECRET (Settings → Social).');
    const redirectUri = redditRedirectUri(request.headers.get('host') || '');
    return { url: redditConsentUrl({ redirectUri }), redirectUri };
  },
};

export async function GET(request, { params }) {
  const { provider } = await params;
  const fn = PROVIDERS[provider];
  if (!fn) return NextResponse.json({ error: `Unknown provider "${provider}".` }, { status: 400 });
  try {
    const { url } = fn(request);
    return NextResponse.redirect(url);
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
