import { NextResponse } from 'next/server';
import { readFeeds, writeFeeds } from '@/lib/content';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ feeds: readFeeds() });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const url = String(body.url || '').trim();
  const name = String(body.name || '').trim();
  if (!url) return NextResponse.json({ error: 'A feed URL is required.' }, { status: 400 });
  const feeds = readFeeds();
  if (feeds.some((f) => f.url === url)) return NextResponse.json({ error: 'That feed is already added.' }, { status: 400 });
  feeds.push({ name: name || new URL(url).hostname, url });
  writeFeeds(feeds);
  return NextResponse.json({ ok: true, feeds });
}

export async function DELETE(request) {
  const url = new URL(request.url);
  const target = url.searchParams.get('url') || '';
  const feeds = readFeeds().filter((f) => f.url !== target);
  writeFeeds(feeds);
  return NextResponse.json({ ok: true, feeds });
}
