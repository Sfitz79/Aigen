import { NextResponse } from 'next/server';
import { classifyLeadIntent, createSmartReply } from '@/lib/leadReplies';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Generate an instant auto-reply for a lead message without sending anything.
 * Used by the dashboard to preview, by tests, and by future form/API integrations.
 *
 * POST { message: "looking for a gaming pc for my son, budget 1700" }
 * -> { ok, intent, reply, build? }
 */
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const message = String(body.message || '').trim();

  if (!message) {
    return NextResponse.json({ ok: false, error: 'message is required.' }, { status: 400 });
  }

  const intent = classifyLeadIntent(message);
  const smart = await createSmartReply(message);

  if (!smart.ok) {
    return NextResponse.json({ ok: false, error: smart.error || 'Reply generation failed.' }, { status: 502 });
  }

  return NextResponse.json({
    ok: true,
    intent: smart.intent,
    perfHint: smart.perfHint || null,
    reply: smart.reply || null,
    build: smart.build
      ? {
          source: smart.build.source,
          total: smart.build.total,
          delivery: smart.build.delivery,
          all_in_total: smart.build.all_in_total,
          complete: smart.build.complete,
          componentCount: Array.isArray(smart.build.components) ? smart.build.components.length : 0,
        }
      : null,
  });
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    usage: 'POST { message } -> intent/reply/build preview. PC_BUILDER_LOCAL=1 uses the local builder.',
    examples: [
      'im looking for complete gaming pc for my son that plays cyberpunk and call of duty my budget is 1700',
      'can anyone help my pc is running slow',
      'can anyone help im having problems with low fps on games',
    ],
  });
}