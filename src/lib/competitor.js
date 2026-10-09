import { readJson, writeJson, fetchFeed, parseRss } from './content.js';
import { fbPagePosts, postUrl } from './social.js';
import { stripTags } from './utils.js';

export function readSources() {
  const s = readJson('competitors.json', []);
  return Array.isArray(s) ? s : [];
}

export function writeSources(sources) {
  writeJson('competitors.json', sources);
}

export function readCompetitorItems() {
  const s = readJson('competitor-items.json', []);
  return Array.isArray(s) ? s : [];
}

export function writeCompetitorItems(items) {
  writeJson('competitor-items.json', items);
}

function absoluteUrl(href, base) {
  try {
    return new URL(href, base).href;
  } catch {
    return '';
  }
}

function discoverFeedUrl(html, base) {
  const rel = html.match(/<link[^>]+rel=["']alternate["'][^>]*type=["'](?:application\/rss\+xml|application\/atom\+xml|text\/xml)["'][^>]*href=["']([^"']+)["']/i)
    || html.match(/<link[^>]+type=["'](?:application\/rss\+xml|application\/atom\+xml|text\/xml)["'][^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i);
  return rel ? absoluteUrl(rel[1], base) : '';
}

function pickMeta(html, name) {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]+content=["']([^"']*)["']`, 'i');
  const hit = html.match(re);
  return hit ? stripTags(hit[1]) : '';
}

async function fetchHtml(url, timeoutMs = 20000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function scrapeWebPage(src, html, base) {
  const out = [];
  const seen = new Set();
  const now = new Date().toISOString();

  const push = (title, link, snippet, kind) => {
    const full = link && /^https?:/i.test(link) ? link : absoluteUrl(link, base);
    if (!full || seen.has(full)) return;
    seen.add(full);
    const t = stripTags(title).slice(0, 160);
    if (!t) return;
    out.push({
      title: t,
      link: full,
      snippet: stripTags(snippet || '').slice(0, 500),
      pubDate: now,
      source: src.name,
      type: 'web',
      kind,
    });
  };

  const title = stripTags(pickMeta(html, 'og:title') || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') || src.name;
  const desc = stripTags(pickMeta(html, 'og:description') || pickMeta(html, 'description') || '');
  push(title, base, desc, 'page');

  const linkRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = linkRe.exec(html))) {
    const href = m[1].trim();
    const text = stripTags(m[2]);
    if (!href || href.startsWith('#') || /^(javascript:|mailto:|tel:)/i.test(href)) continue;
    if (text.length < 8 || text.length > 200) continue;
    const full = /^https?:/i.test(href) ? href : absoluteUrl(href, base);
    if (!full) continue;
    if (seen.has(full)) continue;
    if (/\.(jpg|jpeg|png|gif|webp|svg|css|js|pdf|zip)([?#]|$)/i.test(full)) continue;
    const sameHost = new URL(full).hostname === new URL(base).hostname;
    if (!sameHost) continue;
    seen.add(full);
    const kind = /£\s?[\d,.]+|price|basket|cart|config|build|prebuilt|gaming pc|desktop/i.test(text + ' ' + href) ? 'product' : 'link';
    out.push({
      title: text.slice(0, 160),
      link: full,
      snippet: '',
      pubDate: now,
      source: src.name,
      type: 'web',
      kind,
    });
    if (out.length >= 24) break;
  }

  const deduped = out.filter((it, i) => out.findIndex((x) => x.link === it.link) === i);
  const products = deduped.filter((it) => it.kind === 'product');
  const rest = deduped.filter((it) => it.kind !== 'product').slice(0, 12);
  return [...products, ...rest].slice(0, 20).map(({ kind, ...it }) => it);
}

async function fetchWebSource(src) {
  const html = await fetchHtml(src.ref);
  const feedUrl = discoverFeedUrl(html, src.ref);
  if (feedUrl) {
    try {
      const xml = await fetchFeed(feedUrl);
      const parsed = parseRss(xml, src.name);
      if (parsed.length) return parsed.map((it) => ({ ...it, type: 'web' }));
    } catch {}
  }
  return scrapeWebPage(src, html, src.ref);
}

export async function fetchCompetitorItems(sources, fbToken) {
  const results = await Promise.allSettled(
    sources.map(async (src) => {
      if (src.type === 'facebook') {
        const posts = await fbPagePosts(src.ref, fbToken, 15);
        return posts.map((p) => ({
          title: (p.message || '(photo / no text)').split('\n')[0].slice(0, 140),
          link: postUrl(src.ref, p),
          snippet: (p.message || '').slice(0, 500),
          pubDate: new Date(p.created_time).toISOString(),
          source: src.name,
          type: 'facebook',
          postId: p.id || '',
          reactions: p.reactions?.summary?.total_count ?? null,
          comments: p.comments?.summary?.total_count ?? null,
          shares: p.shares?.count ?? null,
        }));
      }
      if (src.type === 'web') {
        return fetchWebSource(src);
      }
      const xml = await fetchFeed(src.ref);
      return parseRss(xml, src.name).map((it) => ({ ...it, type: 'rss' }));
    }),
  );

  const items = results.flatMap((r, i) => (r.status === 'fulfilled' ? r.value.map((it) => ({ ...it, feedId: sources[i]?.id })) : []));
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
  return { items: uniq, failed: results.filter((r) => r.status === 'rejected').length };
}
