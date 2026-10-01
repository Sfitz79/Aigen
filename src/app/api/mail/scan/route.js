import { NextResponse } from 'next/server';
import { requireAuth, apiError } from '@/lib/apiUtils';
import { runEmailScan } from '@/lib/emailScan';
import { primeOutreach, flushOutreach } from '@/lib/outreach';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  try {
    // The scan stages outreach items and re-runs the quality gate, so the outbox
    // is mutated here. Without prime+flush the durable write is fire-and-forget
    // and a cold start loses the whole result of the scan.
    await primeOutreach();
    const result = await runEmailScan({ force: true });
    const persisted = await flushOutreach();
    return NextResponse.json({
      ...result,
      persisted: persisted.ok !== false,
      ...(persisted.ok === false ? { persistenceError: persisted.error } : {}),
    });
  } catch (error) {
    return apiError(error?.message || error, 500);
  }
}
