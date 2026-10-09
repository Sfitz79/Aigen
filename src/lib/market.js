import fs from 'node:fs';
import path from 'node:path';
import { fetchFeed, parseRss } from './content.js';
import { readRuntimeJson, writeRuntimeJson } from './runtimeStore.js';

const MARKET_FILE = path.join(process.cwd(), 'public', 'content', 'market.json');

export const MARKET_FEEDS = [
  { name: 'HotUKDeals (deal demand)', url: 'https://www.hotukdeals.com/rss/hot' },
  { name: 'Reddit r/buildapcsalesuk (price/stock chatter)', url: 'https://www.reddit.com/r/buildapcsalesuk/.rss' },
  { name: 'Reddit r/buildapc (demand questions)', url: 'https://www.reddit.com/r/buildapc/.rss' },
];

// PC-hardware signals. IMPORTANT: tokens must be word-boundary aware so junk
// like "Frampton" (contains 'ram'), "RAMYPOKET" (contains 'ram'), "iPhone Case"
// (contains 'case') or "Custom Spec Guitars" (contains 'custom') can NEVER pass.
// Strong PC terms that alone qualify an item:
const PC_STRONG = /\b(gpu|graphics\s?card|video\s?card|cpu|processor|motherboard|ryzen|threadripper|core\s?i[3579]|core\s?ultra|rtx\s?[0-9]|gtx\s?[0-9]|rx\s?[0-9]|radeon|nvme|m\.2|ddr[345]|ssd|psu|power\s?supply|gaming\s?pc|gaming\s?desktop|gaming\s?laptop|gaming\s?monitor|gaming\s?keyboard|gaming\s?mouse|gaming\s?chair|prebuilt|pre-built|desktop\s?pc|pc\s?tower|tower\s?case|144hz|165hz|240hz|360hz|ultrawide|oled\s?monitor|nvidia|amd\s?ryzen|intel\s?core|corsair|asus\s?rog|cooler\s?master|noctua|be\s?quiet|logitech|razer|steelseries|hyperx|crucial|kingston|seagate|western\s?digital|samsung\s?evo|cpu\s?cooler|aio\s?cooler|water\s?cooling|pcie|usb-c|m\.2\s?nvme|graphics%2Card)\b/i;
// Softer PC words — only count if a strong PC term is also present (pairs catch
// "PC case" / "RGB keyboard" without letting "Case" win for an iPhone case):
const PC_SOFT = /\b(pc|desktop|tower|monitor|screen|case|ram|memory|ssd|hdd|keyboard|mouse|headset|cooler|fan|rgb|motherboard|cpu|gpu|graphics|gaming|build|prebuilt|custom|oled|4k|8k)\b/i;
// Junk categories we never want to promote on a PC builder brand, even if a
// token above sneaks in (e.g. "RAMYPOKET", "Custom Spec Guitar", "Exercise Bike").
// The trailing (?:s|es)? keeps plurals ("guitars" "shoes" "cases") blocked.
const JUNK_BLOCK = /\b(?:vinyl|lp|record|guitar|instrument|bass|percussion|perfume|parfum|cologne|fragrance|golf|hedge\s?trimmer|lawn|garden|book|kindle|ebook|blu-?ray|dvd|movie|album|music|walking\s?pad|treadmill|exercise\s?bike|stationary\s?bike|bike|bicycle|furniture|sofa|mattress|wardrobe|clothing|dress|jacket|t-?shirt|shoe|sneaker|handbag|purse|watch|jewellery|jewelry|toy|lego|plush|food|coffee|tea|wine|beer|whisky|whiskey|spirits|snack|sweets|candy|milk|cheese|sandwich|pizza|kitchen|kettle|toaster|blender|vacuum|mop|cleaning|shampoo|soap|skincare|cosmetics|makeup|toothbrush|supplement|vitamin|protein|gym|yoga|camping|fishing|suitcase|luggage|umbrella|stationery|printer\s?ink|photo\s?frame|candle|air\s?fryer|pressure\s?washer|car\s?accessory|phone\s?case|phone\s?cover|screen\s?protector|smartphone|iphone|samsung\s?galaxy|tablet|earbuds|headphone|speaker|soundbar|projector|power\s?bank|wireless\s?charger)(?:s|es)?\b/i;

const PC_FILTER = (text) => {
  const t = String(text);
  if (JUNK_BLOCK.test(t)) return false;
  // Strong PC signal alone is enough.
  if (PC_STRONG.test(t)) return true;
  // Soft PC word only counts when paired with a second PC word, so a lone
  // "gaming" in a console-game title or "case" in a perfume-listing cannot pass.
  const softHits = (t.match(PC_SOFT) || []).length;
  return softHits >= 2;
};

// Strip the price OUT of the feed title. HotUKDeals RSS mangles £ into ° —
// normalise it back so our price extraction picks up real GBP figures.
const PRICE_NORM = t => String(t).replace(/°/g, '£');

const STOCK_HINTS = /out of stock|back in stock|restock|in stock now|limited stock|pre-?order|shortage|launch|release|newly? (launch|released)|just (released|launched)/i;

export function readMarket() {
  return readRuntimeJson(['content', 'market.json'], { items: [], brief: null, pulledAt: null });
}

export function writeMarket(data) {
  // Must not write into the deployment bundle: on Vercel /var/task is read-only.
  return writeRuntimeJson(['content', 'market.json'], data);
}

export async function fetchMarketItems() {
  const results = await Promise.allSettled(MARKET_FEEDS.map((f) => fetchFeed(f.url).then((xml) => parseRss(xml, f.name))));
  const items = [];
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    const feed = MARKET_FEEDS[i];
    for (const it of r.value) {
      const raw = `${it.title} ${it.snippet}`;
      if (!PC_FILTER(raw)) continue;
      const text = PRICE_NORM(raw);
      const price = (text.match(/£\s?([\d,]+\.?\d{0,2})/) || [])[1];
      items.push({
        title: it.title,
        link: it.link,
        source: feed.name,
        pubDate: it.pubDate || '',
        price,
        stockNote: STOCK_HINTS.test(text) ? (text.match(STOCK_HINTS)[0].toLowerCase()) : '',
      });
    }
  });
  const seen = new Set();
  const uniq = items.filter((i) => {
    const k = i.link || i.title;
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  uniq.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  return uniq.slice(0, 60);
}

export function marketContext() {
  const m = readMarket();
  if (!m || !m.brief) return '';
  const b = m.brief;
  const asText = (v) => {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object') return String(v.title || v.keyword || v.query || v.name || '');
    return String(v);
  };
  const clean = (arr) => (arr || []).map(asText).map((s) => s.replace(/\[object\s+Object\]/g, ' ').replace(/\s{2,}/g, ' ').trim()).filter(Boolean);
  return `\n\n=== CURRENT MARKET PULSE (auto-pulled from deal boards + builder communities) ===
Trending / high demand: ${clean(b.topSellers).join('; ') || 'n/a'}
Demand signals: ${clean(b.demand).join('; ') || 'n/a'}
Stock / availability notes: ${clean(b.stockNotes).join('; ') || 'n/a'}
Key trends to reference: ${clean(b.trends).join('; ') || 'n/a'}
Referencing these specifics makes copy feel current, but don't invent prices you can't verify.`;
}
