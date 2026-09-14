import { NextResponse } from 'next/server';
import { readCreatorFeed, fetchCreatorFeeds, buildCreditPost } from '@/lib/creatorFeeds';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const cacheOnly = url.searchParams.get('cache') === '1';
  if (cacheOnly) {
    return NextResponse.json({ ...readCreatorFeed(), cached: true });
  }
  const data = await fetchCreatorFeeds();
  return NextResponse.json({ ...data, cached: false });
}

/**
 * POST /api/creator-feed — generate a credit post draft for a single item
 * { item, angle?, tone? } → { draft }
 */
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const item = body.item;
  if (!item || !item.link) return NextResponse.json({ error: 'Item with link is required.' }, { status: 400 });
  const draft = buildCreditPost(item, { angle: body.angle || 'share', tone: body.tone || 'enthusiastic' });
  return NextResponse.json({ draft });
}
