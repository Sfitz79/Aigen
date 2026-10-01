import { NextResponse } from 'next/server';
import { searchFootage, searchAndDownload, getFootageSettings } from '@/lib/footage';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const query = (url.searchParams.get('q') || '').trim();
  if (!query) return NextResponse.json({ error: 'A search query is required.' }, { status: 400 });

  const width = Number(url.searchParams.get('width')) || 1920;
  const height = Number(url.searchParams.get('height')) || 1080;
  const perPage = Number(url.searchParams.get('per_page')) || 10;

  try {
    const results = await searchFootage(query, { width, height, perPage });
    return NextResponse.json({ results, query, settings: getFootageSettings() });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { query, width = 1920, height = 1080, targetDuration = 30, maxClipDuration = 6 } = await request.json();
    if (!query) return NextResponse.json({ error: 'A search query is required.' }, { status: 400 });

    const result = await searchAndDownload(query, { width, height, targetDuration, maxClipDuration });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
const cache = {};async function search(query) { if (cache[query]) return cache[query]; const result = await originalSearch(query); cache[query] = result; return result; }
