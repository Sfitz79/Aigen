import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { appendLead } from '@/lib/leads';
import { autoReplyWhatsApp } from '@/lib/outreach';

export const dynamic = 'force-dynamic';

function parsePayload(body) {
  const out = [];
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change.value || {};
      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const msg of messages) {
        out.push({
          from: msg.from || '',
          timestamp: msg.timestamp || String(Date.now()),
          type: msg.type || 'text',
          text: msg.text?.body || msg.caption || '',
          profileName: value.contacts?.[0]?.profile?.name || '',
          caption: msg.image?.caption || msg.video?.caption || '',
        });
      }
    }
  }
  return out;
}

export async function GET(request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');

  if (mode === 'subscribe' && token === CONFIG.waVerifyToken && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return new NextResponse('Verification failed', { status: 403 });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));

  if (body?.object !== 'whatsapp_business_account') {
    return NextResponse.json({ error: 'Not a WhatsApp webhook payload.' }, { status: 404 });
  }

  const messages = parsePayload(body);
  const stored = [];
  const replies = [];
  for (const m of messages) {
    if (!m.from) continue;
    const snippet = (m.text || m.caption || `[${m.type}]`).slice(0, 300);
    const result = appendLead({
      platform: 'whatsapp',
      source: 'webhook',
      leadName: m.profileName || m.from,
      messageSnippet: snippet,
      phone: m.from,
      status: 'new',
    });
    stored.push({ from: m.from, ok: result.ok, added: result.added, score: result.score, tags: result.tags });

    // Mandate #3: auto-send tailored product/service info to buyer-intent
    // messages. This is a light, immediate action (no heavy resources).
    if (m.from) {
      const reply = await autoReplyWhatsApp({ from: m.from, message: snippet, profileName: m.profileName || '' });
      replies.push({ from: m.from, replied: reply.replied, stagedId: reply.staged, error: reply.error });
    }
  }

  return NextResponse.json({ ok: true, received: messages.length, stored, replies });
}
