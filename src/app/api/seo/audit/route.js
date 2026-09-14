import { NextResponse } from 'next/server';
import { fetchHtml, auditPage } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const target = url.searchParams.get('url') || '';
  if (!/^https?:\/\//i.test(target)) return NextResponse.json({ error: 'A full URL is required (e.g. https://pctechguyonline.com).' }, { status: 400 });
  try {
    const { html, finalUrl } = await fetchHtml(target);
    return NextResponse.json({ audit: auditPage(target, html), finalUrl });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
