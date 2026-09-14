import { NextResponse } from 'next/server';
import { collectAllSocialAnalytics, socialConnectSummary } from '@/lib/socialAnalytics';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const days = Math.min(90, Math.max(7, Number(url.searchParams.get('days')) || 30));
  const live = url.searchParams.get('live') === '1';

  try {
    const [liveData, connectSummary] = await Promise.all([
      live ? collectAllSocialAnalytics(days) : null,
      socialConnectSummary(),
    ]);

    return NextResponse.json({
      days,
      fetchedAt: new Date().toISOString(),
      live: liveData || null,
      connect: connectSummary,
    });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
