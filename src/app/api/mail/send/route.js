import { NextResponse } from 'next/server';
import { requireAuth, apiError } from '@/lib/apiUtils';
import { sendEmail } from '@/lib/mail';
import { readOutreachState } from '@/lib/outreach';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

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
      return apiError(500, error?.message || error);
    }
  }

  // Option B: resend an outbox item by id.
  if (body.outboxId) {
    const outbox = readOutreachState();
    const item = (outbox.items || []).find((it) => it.id === body.outboxId);
    if (!item) return apiError(404, 'Outbox item not found.');
    if (item.channel !== 'email') return apiError(400, 'Item is not an email channel message.');
    try {
      const res = await sendEmail({
        to: item.to,
        subject: item.emailSubject || 'Message from PCTechGuy',
        text: item.message,
      });
      return NextResponse.json(res);
    } catch (error) {
      return apiError(500, error?.message || error);
    }
  }

  return apiError(400, 'Provide to (compose) or outboxId (resend).');
}
