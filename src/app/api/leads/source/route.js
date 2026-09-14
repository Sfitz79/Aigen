import { NextResponse } from 'next/server';
import { readJson, writeJson } from '@/lib/content';

export const dynamic = 'force-dynamic';

function readFeeds() {
  const f = readJson('lead-feeds.json', []);
  return Array.isArray(f) ? f : [];
}

export async function GET() {
  return NextResponse.json({ feeds: readFeeds() });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || '').trim();
  const url = String(body.url || '').trim();
  const keywords = String(body.keywords || '').split(',').map((k) => k.trim()).filter(Boolean);
  if (!name || !url) return NextResponse.json({ error: 'A feed name and URL are required.' }, { status: 400 });
  const feeds = readFeeds();
  if (feeds.some((f) => f.url === url)) return NextResponse.json({ error: 'That feed is already added.' }, { status: 400 });
  feeds.push({ id: `lf-${Date.now()}`, name, url, keywords });
  writeJson('lead-feeds.json', feeds);
  return NextResponse.json({ ok: true, feeds });
}

export async function DELETE(request) {
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  writeJson('lead-feeds.json', readFeeds().filter((f) => f.id !== id));
  return NextResponse.json({ ok: true, feeds: readFeeds() });
}
