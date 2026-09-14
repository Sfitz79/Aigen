import { NextResponse } from 'next/server';
import { disconnectSocial } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

const PROVIDERS = ['facebook', 'x', 'linkedin', 'tiktok', 'threads', 'reddit'];

export async function POST(_request, { params }) {
  const { provider } = await params;
  if (!PROVIDERS.includes(provider)) {
    return NextResponse.json({ error: `Unknown provider "${provider}".` }, { status: 400 });
  }
  disconnectSocial(provider);
  return NextResponse.json({ ok: true });
}
