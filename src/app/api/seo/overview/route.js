import { after, NextResponse } from 'next/server';
import { getOverview } from '@/lib/seoOverview';
import { pageSpeedDue, readPageSpeed, refreshPageSpeed } from '@/lib/pagespeed';

export const dynamic = 'force-dynamic';

/**
 * The GSC/GA4/PageSpeed numbers, from the ONE shared live source.
 *
 * The fetching, the caching and the freshness stamping all moved to
 * src/lib/seoOverview.js so the dashboard and this tab can never disagree again.
 *
 * History of the two bugs that lived here, both measured:
 *
 * 1. This route wrote its cache to public/analytics/, which is READ-ONLY on
 *    Vercel. Every refresh threw EROFS while the route still returned the
 *    committed numbers - stale data presented as current, with no error. The
 *    writes go through runtimeStore now.
 *
 * 2. Even after that, runtimeStore's Vercel mirror is per-instance and wiped on
 *    redeploy, so a cold start reverted to the committed seed. The cache is now
 *    additionally written to the durable private Blob store, and read back from
 *    it first.
 *
 * `?cache=1` returns the cached copy only. `?force=1` bypasses the TTL and
 * re-queries Google, which is what the Boss's Refresh button should call.
 */
export async function GET(request) {
  const url = new URL(request.url);
  const days = Math.min(90, Math.max(7, Number(url.searchParams.get('days')) || 30));
  const force = url.searchParams.get('force') === '1';
  const cacheOnly = url.searchParams.get('cache') === '1';

  const data = await getOverview({ days, force, cacheOnly });

  const pagespeed = await readPageSpeed(data);
  if (!cacheOnly && pageSpeedDue(pagespeed)) after(() => refreshPageSpeed(pagespeed));
  const { pagespeed: oldPageSpeedError, ...errors } = data.errors || {};
  return NextResponse.json({
    ...data,
    errors,
    pagespeed,
    cached: data.cached === true,
    stale: data.stale === true,
    asOf: data.asOf || null,
  });
}
