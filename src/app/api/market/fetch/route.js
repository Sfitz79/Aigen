import { NextResponse } from 'next/server';
import { readMarket, writeMarket, fetchMarketItems } from '@/lib/market';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const cacheOnly = url.searchParams.get('cache') === '1';
  const m = readMarket();
  if (cacheOnly) {
    return NextResponse.json({ items: m.items || [], total: m.items?.length || 0, cached: true });
  }
  const items = await fetchMarketItems();
  writeMarket({ ...m, items, pulledAt: new Date().toISOString() });
  return NextResponse.json({ items, total: items.length, cached: false });
}
