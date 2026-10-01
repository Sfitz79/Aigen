import { NextResponse } from 'next/server';
import { readOutreachState, stageOutreach, sendStaged, primeOutreach, flushOutreach } from '@/lib/outreach';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  // Load the durable outbox from Neon first. Without this the read falls back to
  // the ephemeral per-instance file, which on Vercel is empty - the queue showed
  // 0 ready while 50 items sat in the database.
  await primeOutreach();
  const outbox = readOutreachState();
  return NextResponse.json({
    ok: true,
    ready: (outbox.items || []).filter((it) => it.status === 'ready').length,
    sent: (outbox.items || []).filter((it) => it.status === 'sent').length,
    needsAction: (outbox.items || []).filter((it) => it.status === 'needs_action' || it.status === 'error').length,
    items: (outbox.items || []).slice(0, 20).map((it) => ({
      id: it.id,
      createdAt: it.createdAt,
      platform: it.platform,
      channel: it.channel,
      to: it.to,
      leadSnippet: it.leadSnippet,
      score: it.score,
      status: it.status,
      message: it.message,
      error: it.error || '',
    })),
    lastSendAt: outbox.lastSendAt || null,
  });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const action = body.action || 'send';

  if (action === 'send') {
    const result = await sendStaged({ channel: body.channel || null });
    return NextResponse.json({ ok: true, ...result });
  }

  if (action === 'stage') {
    const result = await stageOutreach({
      lead: body.lead || {},
      channel: body.channel || 'whatsapp',
      autoSend: !!body.autoSend,
      prioritize: body.prioritize || '',
    });
    return NextResponse.json(result);
  }

  return NextResponse.json({ error: 'Unknown action. Use "send" or "stage".' }, { status: 400 });
}