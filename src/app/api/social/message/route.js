import { NextResponse } from 'next/server';
import { getSocialToken } from '@/lib/socialAuth';
import { messengerSend, whatsappSend, whatsappSendTemplate, whatsappTemplates } from '@/lib/social';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { channel, to, recipientId, message, messagingType, templateName, templateLanguage } = body;
  if (!message?.trim() && !templateName) return NextResponse.json({ error: 'Message content is required.' }, { status: 400 });

  try {
    if (channel === 'messenger') {
      if (!recipientId) return NextResponse.json({ error: 'Messenger recipient (PSID) is required.' }, { status: 400 });
      const t = await getSocialToken('messenger');
      const res = await messengerSend(t.pageId, recipientId, message, t.token, messagingType || 'RESPONSE');
      return NextResponse.json({ ok: true, id: res?.message_id || res?.mid || null, platform: 'messenger' });
    }
    if (channel === 'whatsapp') {
      if (!to) return NextResponse.json({ error: 'WhatsApp recipient phone number is required.' }, { status: 400 });
      const t = await getSocialToken('whatsapp');
      let res;
      if (templateName) {
        res = await whatsappSendTemplate(t.phoneNumberId, to, templateName, templateLanguage || 'en_US', t.token);
      } else {
        res = await whatsappSend(t.phoneNumberId, to, message, t.token);
      }
      return NextResponse.json({ ok: true, id: res?.messages?.[0]?.id || res?.id || null, platform: 'whatsapp' });
    }
    return NextResponse.json({ error: `Unknown channel "${channel}".` }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

export async function GET(request) {
  const url = new URL(request.url);
  const channel = url.searchParams.get('channel');
  try {
    if (channel === 'whatsapp' || channel === 'whatsapp-templates') {
      const t = await getSocialToken('whatsapp');
      if (channel === 'whatsapp-templates') {
        if (!t.token || !t.businessAccountId) {
          return NextResponse.json({ templates: [], configured: false, reason: 'WhatsApp token or WABA id not configured.' });
        }
        try {
          const templates = await whatsappTemplates(t.businessAccountId, t.token);
          return NextResponse.json({ templates, configured: true });
        } catch (err) {
          // A misconfigured WABA id is a setup problem, not a server fault.
          // Return 200 with the reason so the panel can show it instead of
          // logging an opaque 500 on every poll.
          return NextResponse.json({ templates: [], configured: false, reason: err.message });
        }
      }
      return NextResponse.json({ configured: !!(t.token && t.phoneNumberId), phoneNumberId: t.phoneNumberId });
    }
    if (channel === 'messenger') {
      const t = await getSocialToken('messenger');
      return NextResponse.json({ configured: !!(t.token && t.pageId), pageId: t.pageId });
    }
    const m = await getSocialToken('messenger');
    const w = await getSocialToken('whatsapp');
    return NextResponse.json({
      messenger: { configured: !!(m.token && m.pageId), pageId: m.pageId },
      whatsapp: { configured: !!(w.token && w.phoneNumberId), phoneNumberId: w.phoneNumberId },
    });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
