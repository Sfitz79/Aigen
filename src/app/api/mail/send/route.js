import { NextResponse } from 'next/server';
import { requireAuth, apiError } from '@/lib/apiUtils';
import { sendEmail } from '@/lib/mail';
import { readOutreachState, primeOutreach } from '@/lib/outreach';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  // The resend-by-id branch below reads the durable outbox. Unprimed, it looks
  // through the per-instance copy - empty on a Vercel cold start - so a genuine
  // staged email reports 404 "Outbox item not found" while it sits in Neon.
  // The Boss is told an email he can see in the UI does not exist.
  await primeOutreach();

  const body = await request.json().catch(() => ({}));

  // Option A: compose a fresh email.
  if (body.to) {
    try {
      const res = await sendEmail({
        to: body.to,
        subject: body.subject || 'Message from PCTechGuy',
        text: body.text || body.body || '',
        html: body.html || null,
        replyTo: body.replyTo || null,
      });
      return NextResponse.json(res);
    } catch (error) {
      return apiError(error?.message || error, 500);
    }
  }

  // Option B: resend an outbox item by id.
  if (body.outboxId) {
    const outbox = readOutreachState();
    const item = (outbox.items || []).find((it) => it.id === body.outboxId);
    if (!item) return apiError('Outbox item not found.', 404);
    if (item.channel !== 'email') return apiError('Item is not an email channel message.', 400);
    try {
      const res = await sendEmail({
        to: item.to,
        subject: item.emailSubject || 'Message from PCTechGuy',
        text: item.message,
      });
      return NextResponse.json(res);
    } catch (error) {
      return apiError(error?.message || error, 500);
    }
  }

  return apiError('Provide to (compose) or outboxId (resend).', 400);
}
