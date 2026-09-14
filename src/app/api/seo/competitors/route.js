import { NextResponse } from 'next/server';
import { readJson, writeJson } from '@/lib/content';
import { seoProbe } from '@/lib/seo';

export const dynamic = 'force-dynamic';

function readDomains() {
  const d = readJson('seo-domains.json', []);
  return Array.isArray(d) ? d : [];
}

export async function GET(request) {
  const url = new URL(request.url);
  const refresh = url.searchParams.get('refresh') === '1';
  const domains = readDomains();
  if (domains.length === 0) return NextResponse.json({ competitors: [], domains: 0 });

  if (!refresh) {
    const cached = readJson('seo-competitors.json', []);
    if (Array.isArray(cached) && cached.length > 0) return NextResponse.json({ competitors: cached, domains: cached.length, cached: true });
  }

  const results = await Promise.allSettled(domains.map((d) => seoProbe(d)));
  const competitors = results.map((r) => (r.status === 'fulfilled' ? r.value : { domain: r.reason?.message?.split(' ')[0] || '?', homepageError: r.reason?.message }));
  writeJson('seo-competitors.json', competitors);
  return NextResponse.json({ competitors, domains: competitors.length });
}
