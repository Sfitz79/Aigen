import { NextResponse } from 'next/server';
import { reviewApp, reviewStatus } from '@/lib/appReview';
import { requireAuth } from '@/lib/apiUtils';
import { startSelfImprovementLoop } from '@/lib/genieSelf';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET() {
  startSelfImprovementLoop();
  return NextResponse.json(reviewStatus());
}

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  try {
    const body = await request.json().catch(() => ({}));
    const out = await reviewApp({ apply: body.apply === 'auto' || body.apply === 'all' ? body.apply : 'report', categories: body.categories });
    return NextResponse.json(out);
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error.message || error) }, { status: 500 });
  }
}