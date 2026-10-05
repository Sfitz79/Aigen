import { NextResponse } from 'next/server';
import { mailStatus, isMailConfigured } from '@/lib/mail';
import { readOutreachState, primeOutreach } from '@/lib/outreach';

export const dynamic = 'force-dynamic';

export async function GET() {
  // Prime before reading the outbox. Unprimed this answers from the per-instance
  // copy, which is EMPTY on a Vercel cold start - so this route reported
  // `emailItems: []` while the real staged emails sat in Neon. Same defect that
  // made 50 ready outreach items invisible, still open on this route.
  await primeOutreach();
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
