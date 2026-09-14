import { NextResponse } from 'next/server';
import { readSources, fetchCompetitorItems, writeCompetitorItems, readCompetitorItems } from '@/lib/competitor';
import { getSocialToken } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const cacheOnly = url.searchParams.get('cache') === '1';
  const sources = readSources();
  if (cacheOnly) {
    return NextResponse.json({ items: readCompetitorItems(), total: 0, failed: 0, cached: true, needsFbToken: false });
  }
  if (sources.length === 0) return NextResponse.json({ items: [], total: 0, failed: 0, needsFbToken: false });
  const needsFb = sources.some((s) => s.type === 'facebook');
  const fb = needsFb ? await getSocialToken('facebook') : null;
  const fbToken = fb?.userToken || fb?.token || '';
  if (needsFb && !fbToken) {
    return NextResponse.json({ error: 'Facebook monitoring needs your Facebook user token (Settings → Social, or connect Facebook on the Social tab).' }, { status: 400 });
  }
  try {
    const { items, failed } = await fetchCompetitorItems(sources, fbToken);
    const existing = readCompetitorItems();
    const merged = [];
    const seen = new Set();
    for (const it of [...items, ...existing]) {
      const k = it.link || it.postId;
      if (k && !seen.has(k)) {
        seen.add(k);
        merged.push(it);
      }
    }
    merged.sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));
    const capped = merged.slice(0, 2000);
    writeCompetitorItems(capped);
    return NextResponse.json({ items: capped.slice(0, 100), total: capped.length, failed });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
