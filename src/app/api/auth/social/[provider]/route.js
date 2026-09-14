import { NextResponse } from 'next/server';
import {
  facebookConsentUrl,
  xConsentUrl,
  linkedinConsentUrl,
  socialAuthStatus,
  socialLoginPolicy,
} from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

const CONSENT = {
  facebook: (opts) => facebookConsentUrl(opts),
  x: (opts) => xConsentUrl(opts),
  linkedin: (opts) => linkedinConsentUrl(opts),
};

export async function GET(request, { params }) {
  const { provider } = await params;
  const start = CONSENT[provider];
  if (!start) return NextResponse.json({ error: `Unknown provider "${provider}".` }, { status: 400 });

  const policy = socialLoginPolicy();
  if (!policy.enabled) {
    return NextResponse.json(
      { error: 'Social login is not enabled. Set SOCIAL_LOGIN_EMAILS or SOCIAL_LOGIN_USER_IDS in .env.local.' },
      { status: 403 },
    );
  }

  if (!process.env.AUTH_PASSWORD) {
    return NextResponse.json({ error: 'AUTH_PASSWORD is not set, so this studio is already open.' }, { status: 403 });
  }

  const { appConfigured } = socialAuthStatus();
  if (!appConfigured[provider]) {
    return NextResponse.json({ error: `${provider} app credentials not configured (Settings → Social).` }, { status: 400 });
  }

  const rawNext = request.nextUrl.searchParams.get('next');
  const next = rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/home';

  const url = start({ loginNext: next });
  return NextResponse.json({ url });
}
