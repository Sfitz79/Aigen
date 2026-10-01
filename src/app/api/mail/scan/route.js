import { NextResponse } from 'next/server';
import { requireAuth, apiError } from '@/lib/apiUtils';
import { runEmailScan } from '@/lib/emailScan';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  try {
    const result = await runEmailScan({ force: true });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error?.message || error, 500);
  }
}
