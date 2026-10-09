import fs from 'node:fs';
import path from 'node:path';
import { stripTags } from './utils.js';
import { CONFIG } from './config.js';
import { readRuntimeJson, writeRuntimeJson } from './runtimeStore.js';

const CONTENT_DIR = path.join(process.cwd(), 'public', 'content');

export const DEFAULT_FEEDS = [
  { name: 'TechRadar', url: 'https://www.techradar.com/rss' },
  { name: "Tom's Hardware", url: 'https://www.tomshardware.com/feeds/all' },
  { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
  { name: 'VideoCardz', url: 'https://videocardz.com/feed' },
  { name: 'KitGuru', url: 'https://www.kitguru.net/feed/' },
  { name: 'PC Gamer', url: 'https://www.pcgamer.com/rss/' },
  { name: 'Overclock3D', url: 'https://overclock3d.net/feed/' },
];

export function readFeeds() {
  // FIXED 2026-10-02: prefer the runtime mirror, fall back to the bundled seed.
  const parsed = readRuntimeJson(['content', 'feeds.json'], null);
  if (Array.isArray(parsed) && parsed.length) return parsed;
  return DEFAULT_FEEDS;
}

export function writeFeeds(feeds) {
  // FIXED 2026-10-02. Same EROFS class as writeJson: this wrote directly into
  // /var/task/public/content/feeds.json, which is read-only on Vercel.
  writeRuntimeJson(['content', 'feeds.json'], feeds);
}

export function readItems() {
  const parsed = readRuntimeJson(['content', 'items.json'], null);
  if (Array.isArray(parsed)) return parsed;
  return [];
}

export function writeItems(items) {
  // Must not write into the deployment bundle: on Vercel /var/task is read-only.
  writeRuntimeJson(['content', 'items.json'], items);
}

export function readJson(fileName, fallback) {
  // FIXED 2026-10-02: was a direct read of the bundled path. Preferred the
  // runtime mirror first so a value written during this warm instance is visible.
  const parsed = readRuntimeJson(['content', fileName], null);
  if (parsed !== null && parsed !== undefined) {
    if (Array.isArray(parsed) && Array.isArray(fallback)) return parsed;
    if (parsed && typeof parsed === 'object') return parsed;
    if (Array.isArray(parsed) && !Array.isArray(fallback)) return parsed;
  }
  return fallback;
}

export function writeJson(fileName, value) {
  // FIXED 2026-10-02. This wrote straight into the deployment bundle:
  //   fs.writeFileSync(path.join(CONTENT_DIR, fileName), ...)
  // On Vercel CONTENT_DIR is /var/task/public/content and the filesystem is
  // READ-ONLY, so the leads-sweep workforce job died every run with
  //   EROFS: read-only file system, open '/var/task/public/content/lead-search.json'
  // Confirmed failing in production at 2026-10-01T22:52, 2026-10-02T01:51,
  // 07:25 and 14:07 - four consecutive failures, with an EMPTY note and an EMPTY
  // lastError, so the task board showed only a bare 'error' status.
  //
  // writeItems() immediately above was already converted to writeRuntimeJson;
  // this sibling function was missed, which is why items.json persisted and
  // lead-search.json did not. Same bug class as modelIntel.js and knowledge.js.
  writeRuntimeJson(['content', fileName], value);
}

export function parseRss(xml, sourceName) {
  const out = [];
  const str = String(xml);

  const atomEntries = str.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const raw of atomEntries) {
    const grab = (tag) => {
      const re = new RegExp(`<${tag}(?:[^>]*)>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`, 'i');
      const hit = raw.match(re);
      return hit ? stripTags(hit[1]) : '';
    };
    let link = '';
    const href = raw.match(/<link[^>]*href="([^"]+)"/i);
    if (href) link = href[1].trim();
    const title = grab('title') || link;
    if (!title && !link) continue;
    const media = grabMediaMeta(raw);
    out.push({
      title,
      link,
      snippet: (grab('summary') || grab('content')).slice(0, 500),
      pubDate: new Date(grab('published') || grab('updated')).toISOString(),
      source: sourceName,
      image: media.image || undefined,
      views: media.views,
      videoId: media.videoId,
    });
  }

  const rssItems = str.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const raw of rssItems) {
    const grab = (tag) => {
      const re = new RegExp(`<${tag}(?:[^>]*)>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`, 'i');
      const hit = raw.match(re);
      return hit ? stripTags(hit[1]) : '';
    };
    let link = grab('link');
    if (!link) {
      const href = raw.match(/<link[^>]*href="([^"]+)"/i);
      if (href) link = href[1].trim();
    }
    const title = grab('title') || link;
    if (!title && !link) continue;
    const pubRaw = (raw.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1] || (raw.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i) || [])[1] || '';
    const media = grabMediaMeta(raw);
    out.push({
      title,
      link,
      snippet: grab('description').slice(0, 500),
      pubDate: new Date(pubRaw).toISOString(),
      source: sourceName,
      image: media.image || undefined,
      views: media.views,
      videoId: media.videoId,
    });
  }

  return out;
}

/**
 * Extract the useful bits from a YouTube feed entry that a plain Regex grab
 * misses: media:thumbnail URL, media:statistics view count and the yt:videoId.
 * Returns { image?, views?, videoId? } — all optional, never throws.
 */
function grabMediaMeta(raw) {
  const meta = {};
  try {
    const thumb = raw.match(/<media:thumbnail[^>]*url="([^"]+)"/i);
    if (thumb && thumb[1]) meta.image = thumb[1].trim();
    const views = raw.match(/<media:statistics[^>]*views="([^"]+)"/i);
    if (views && views[1]) meta.views = Number(views[1]) || undefined;
    const vid = raw.match(/<yt:videoId[^>]*>([\s\S]*?)<\/yt:videoId>/i);
    if (vid && vid[1] && vid[1].trim()) meta.videoId = vid[1].trim();
  } catch {}
  return meta;
}

export async function fetchFeed(url, timeoutMs = 20000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; aigen-content/1.0)', accept: 'application/rss+xml, application/xml, text/xml, */*' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let text = decodeUtf8Safely(await res.arrayBuffer());
  if (!/<\s*(rss|feed|channel|entry)[\s>]/i.test(text)) throw new Error('Not an RSS/Atom feed');
  return text;
}

/* Some feeds serve UTF-8 bytes that a proxy/cache layer has already decoded
   once as latin1 and re-encoded, producing mojibake like '£' where a £ sign
   should be ('ÃÆ''£' if double-encoded). Decode the raw bytes as UTF-8, and
   if the result smells like latin1-mangled mojibake, undo the round-trip(s)
   (re-encode to latin1 to recover the original bytes, then decode properly),
   choosing the pass with the least mojibake residue. */
function decodeUtf8Safely(buf) {
  let text = Buffer.from(buf).toString('utf8');
  const mojibakeSignal = (s) =>
    (s.match(/\uFFFD/g) || []).length * 3 +
    (s.match(/[\u00C3\u0084\u00C2]/g) || []).length +
    (s.match(/[\u00E2\u0080\u0094\u00E2\u0080\u0093\u00E2\u0080\u009C\u00E2\u0080\u009D\u00E2\u0080\u0098\u00E2\u0080\u0099]/g) || []).length;
  let best = text;
  let bestSignal = mojibakeSignal(text);
  if (bestSignal === 0) return text;
  let cur = text;
  for (let i = 0; i < 6; i++) {
    let next;
    try { next = Buffer.from(cur, 'latin1').toString('utf8'); } catch { break; }
    if (next === cur) break;
    // Guard: a latin1 round-trip on legitimately-encoded text corrupts it — only
    // accept if mojibake residue strictly decreases and printable share improves.
    const signal = mojibakeSignal(next);
    const printableRatio = (next.match(/[\x20-\x7E\n\r\t]/g) || []).length / Math.max(1, next.length);
    if (signal < bestSignal && printableRatio > 0.5) {
      best = next;
      bestSignal = signal;
      cur = next;
    } else break;
  }
  return best;
}

export function readCommunityDirItems() {
  const dir = CONFIG.pcpitstopDir;
  if (!dir) return [];
  const items = [];
  const walk = (d) => {
    let entries = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(md|txt|json)$/i.test(e.name)) {
        try {
          const text = fs.readFileSync(p, 'utf8').slice(0, 5000);
          items.push({
            title: `${path.basename(e.name, path.extname(e.name))} (community doc)`,
            link: '',
            snippet: stripTags(text).slice(0, 500),
            pubDate: fs.statSync(p).mtime.toISOString(),
            source: 'PCPitstop community',
            community: true,
          });
        } catch {}
      }
    }
  };
  walk(dir);
  return items;
}

export async function fetchCommunityFeed() {
  const url = CONFIG.pcpitstopUrl;
  const items = [];
  if (url) {
    try {
      const xml = await fetchFeed(url);
      items.push(...parseRss(xml, 'PCPitstop community').map((i) => ({ ...i, community: true })));
    } catch (e) {
      items.push({ title: 'PCPitstop community feed offline', link: '', snippet: `Could not fetch ${url}: ${e.message}`, pubDate: new Date().toISOString(), source: 'PCPitstop community', warning: true, community: true });
    }
  }
  const dirItems = readCommunityDirItems();
  const seen = new Set(items.map((i) => i.title));
  for (const it of dirItems) if (!seen.has(it.title)) items.push(it);
  return items;
}
