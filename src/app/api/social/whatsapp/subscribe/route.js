import { NextResponse } from 'next/server';
import { getSocialToken } from '@/lib/socialAuth';
import { whatsappSubscribe } from '@/lib/social';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const t = await getSocialToken('whatsapp');
    if (!t.token || !t.businessAccountId) {
      return NextResponse.json({ error: 'WhatsApp is not configured. Add the API token and business account ID in Settings → Social.' }, { status: 400 });
    }
    const res = await whatsappSubscribe(t.businessAccountId, t.token);
    return NextResponse.json({ ok: true, subscribed: res?.success || true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
