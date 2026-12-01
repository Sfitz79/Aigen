import { NextResponse } from 'next/server';
import { requireAuth, apiError } from '@/lib/apiUtils';
import { runPriceFeedPass, priceFeedStatus } from '@/lib/priceFeedAutomation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/** Configuration, last run and the files currently considered authoritative. */
export async function GET(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  return NextResponse.json({ ok: true, ...(await priceFeedStatus()) });
}

/** Run a supplier feed scan. `{ "dryRun": true }` reports matches without writing. */
export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  try {
    const body = await request.json().catch(() => ({}));
    const result = await runPriceFeedPass({ force: body.force === true, dryRun: body.dryRun === true });
    return NextResponse.json(result, { status: result.ok === false ? 502 : 200 });
  } catch (error) {
    return apiError(error?.message || error, 500);
  }
}
