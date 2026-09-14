import { NextResponse } from 'next/server';
import { mailStatus, isMailConfigured } from '@/lib/mail';
import { readOutreachState } from '@/lib/outreach';

export const dynamic = 'force-dynamic';

export async function GET() {
  const status = await mailStatus();
  const outbox = readOutreachState();
  const emailItems = (outbox.items || [])
    .filter((it) => it.channel === 'email')
    .slice(0, 30)
    .map((it) => ({
      id: it.id,
      createdAt: it.createdAt,
      to: it.to,
      subject: it.emailSubject || '',
      status: it.status,
      error: it.error || '',
      messagePreview: String(it.message || '').slice(0, 120),
      score: it.score,
    }));
  return NextResponse.json({ ...status, emailItems });
}
