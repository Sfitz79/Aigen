import { NextResponse } from 'next/server';
import { readFeeds, readItems, writeItems, fetchFeed, parseRss } from '@/lib/content';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const cacheOnly = url.searchParams.get('cache') === '1';
  const feeds = readFeeds();

  if (cacheOnly) {
    const items = readItems();
    return NextResponse.json({ items, feeds: feeds.length, failed: 0, cached: true });
  }

  if (feeds.length === 0) return NextResponse.json({ items: [], feeds: 0, failed: 0 });

  const results = await Promise.allSettled(feeds.map((f) => fetchFeed(f.url).then((xml) => parseRss(xml, f.name))));

  const items = results.flatMap((r, i) => (r.status === 'fulfilled' ? r.value.map((it) => ({ ...it, feedUrl: feeds[i].url })) : []));
  const seen = new Set();
  const uniq = [];
  for (const it of items) {
    const k = it.link;
    if (k && !seen.has(k)) {
      seen.add(k);
      uniq.push(it);
    }
  }
  uniq.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  const limited = uniq.slice(0, 100);
  writeItems(limited);
  return NextResponse.json({
    items: limited,
    total: uniq.length,
    feeds: feeds.length,
    failed: results.filter((r) => r.status === 'rejected').length,
  });
}
