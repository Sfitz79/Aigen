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

  /*
   * Prime here, not just in the GET. Previously only the read path primed, which
   * is why a GET after a fresh deploy was the thing that fixed visibility - and it
   * means these two branches were working on the per-instance copy. sendStaged()
   * selects from that copy, marks items sent, and writes it back; if the instance
   * was cold it had nothing to select from, so it reported `attempted: 0` and
   * looked broken rather than empty.
   */
  await primeOutreach();

  if (action === 'send') {
    const result = await sendStaged({ channel: body.channel || null });
    /*
     * AWAIT this. sendStaged() calls writeOutbox() and returns without flushing,
     * because writeOutbox is the synchronous writer and its caller owns the durable
     * write. Skipping it means this route answers `ok: true, sent: N` while every
     * one of those N status changes exists only in /tmp and is gone on the next
     * cold start - a sales pipeline that reports progress it did not make.
     */
    const persisted = await flushOutreach();
    return NextResponse.json({ ok: true, ...result, persisted });
  }

  if (action === 'stage') {
    const result = await stageOutreach({
      lead: body.lead || {},
      channel: body.channel || 'whatsapp',
      autoSend: !!body.autoSend,
      prioritize: body.prioritize || '',
    });
    const persisted = await flushOutreach();
    return NextResponse.json({ ...result, persisted });
  }

  return NextResponse.json({ error: 'Unknown action. Use "send" or "stage".' }, { status: 400 });
}