import { NextResponse } from 'next/server';
import { getSocialToken } from '@/lib/socialAuth';
import { messengerSubscribe } from '@/lib/social';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const t = await getSocialToken('messenger');
    if (!t.token || !t.pageId) {
      return NextResponse.json({ error: 'Messenger is not configured. Connect Facebook first.' }, { status: 400 });
    }
    const res = await messengerSubscribe(t.pageId, t.token);
    return NextResponse.json({ ok: true, subscribed: res?.success || true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
