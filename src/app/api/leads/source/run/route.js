import { NextResponse } from 'next/server';
import { runKeywordSearch } from '@/lib/leadSearch';

export const dynamic = 'force-dynamic';

export async function POST() {
  const res = await runKeywordSearch({ sources: ['rss'] });
  if (res.bySource.rss?.error) {
    return NextResponse.json({ error: res.bySource.rss.error, feeds: 0 }, { status: 500 });
  }
  return NextResponse.json({ ok: true, saved: res.filed, candidates: res.candidates, feeds: res.bySource.rss?.configured ?? 1 });
}