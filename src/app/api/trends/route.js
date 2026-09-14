import { NextResponse } from 'next/server';
import { readTrends, writeTrends, fetchTrends } from '@/lib/trends';
import { CONFIG } from '@/lib/config';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const cacheOnly = url.searchParams.get('cache') === '1';
  const kwParam = url.searchParams.get('keywords');
  const geo = url.searchParams.get('geo') || CONFIG.trendsGeo || 'GB';
  const keywords = kwParam ? kwParam.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5) : null;

  const cached = readTrends();
  if (cacheOnly) {
    const cachedDegraded = (cached.keywords || []).length > 0 && (cached.keywords || []).every((k) => k.source === 'autocomplete');
    return NextResponse.json({ keywords: cached.keywords, pulledAt: cached.pulledAt, cached: true, degraded: cachedDegraded || null, errors: cached.errors || {} });
  }

  const defaultKeywords = String(CONFIG.trendsKeywords || 'gaming pc').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5);
  const useKeywords = keywords || (cached.lastKeywords && cached.lastKeywords.length ? cached.lastKeywords : defaultKeywords);
  const apiKeyUsed = Boolean(String(CONFIG.trendsApiKey || '').trim());
  const res = await fetchTrends(useKeywords, { geo, apiKey: apiKeyUsed ? CONFIG.trendsApiKey : '' });

  // Merge: keep any previously cached entry for keywords that failed to refresh,
  // so one rate-limited day doesn't wipe the whole panel.
  const byKeyword = new Map(cached.keywords.map((k) => [k.keyword, k]));
  for (const k of res.keywords) byKeyword.set(k.keyword, k);
  const merged = Array.from(byKeyword.values());

  writeTrends({
    ...cached,
    keywords: merged,
    errors: res.errors,
    lastKeywords: useKeywords,
    pulledAt: res.keywords.length ? new Date().toISOString() : cached.pulledAt || null,
    via: res.via || 'scrape',
  });
  const reported = Object.keys(res.errors).length ? res.errors : null;
  // "Degraded" = we still returned usable data but everything came from the
  // autocomplete fallback (charts blocked/rate-limited). Lets the UI show a
  // calm note instead of a scary error banner when the panel still works.
  const degraded = res.keywords.length > 0 && res.keywords.every((k) => k.source === 'autocomplete') && !apiKeyUsed;
  return NextResponse.json({
    keywords: merged,
    errors: reported,
    degraded: degraded || null,
    pulledAt: new Date().toISOString(),
    cached: false,
    via: res.via || 'scrape',
  });
}
