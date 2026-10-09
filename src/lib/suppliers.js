import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG } from './config.js';
import { fetchFeed, parseRss } from './content.js';

const SUP_DIR = path.join(process.cwd(), 'public', 'suppliers');

export function readSuppliers() {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(SUP_DIR, 'suppliers.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(p)) return p;
  } catch {}
  return [];
}

export function writeSuppliers(s) {
  fs.mkdirSync(SUP_DIR, { recursive: true });
  fs.writeFileSync(path.join(SUP_DIR, 'suppliers.json'), JSON.stringify(s, null, 2), 'utf8');
}

export function readPrices() {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(SUP_DIR, 'prices.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(p)) return p;
  } catch {}
  return [];
}

export function writePrices(p) {
  fs.mkdirSync(SUP_DIR, { recursive: true });
  fs.writeFileSync(path.join(SUP_DIR, 'prices.json'), JSON.stringify(p, null, 2), 'utf8');
}

export function parsePrice(text) {
  const str = String(text || '');
  const sym = str.match(/[\u00a3$€]/);
  if (!sym) return null;
  const num = str.match(/([\u00a3$€])\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+[.,]\d{1,2}|\d+)/);
  if (!num) return null;
  const value = parseFloat(num[2].replace(/,/g, ''));
  if (Number.isNaN(value)) return null;
  return { currency: num[1] === '\u00a3' ? 'GBP' : num[1] === '$' ? 'USD' : 'EUR', value };
}

function normalizeUrl(u) {
  return String(u || '').trim();
}

function productFromRow(raw, supplier) {
  const price = parsePrice(`${raw.price ?? ''} ${raw.price_string ?? ''} ${raw.salePrice ?? ''} ${raw.title ?? ''}`);
  const name = raw.title || raw.name || raw.product || raw.description || '';
  const url = normalizeUrl(raw.link || raw.url || raw.href);
  if (!name && !url) return null;
  return {
    name,
    url,
    price: price ? price.value : null,
    currency: price ? price.currency : null,
    supplier: supplier.name,
    supplierId: supplier.id,
    type: supplier.type,
    category: raw.category || supplier.category || '',
  };
}

export async function fetchSupplierProducts(supplier) {
  if (!supplier.feedUrl) return [];
  const text = await fetchFeed(supplier.feedUrl, 30000);
  const out = [];

  if (supplier.feedType === 'json') {
    const data = JSON.parse(text);
    const arr = Array.isArray(data) ? data : data.products || data.items || data.data || data.results || [];
    for (const row of arr) {
      const p = productFromRow(row, supplier);
      if (p) out.push(p);
    }
  } else if (supplier.feedType === 'csv') {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return out;
    const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim().toLowerCase());
    for (const line of lines.slice(1)) {
      const cells = line.split(',');
      const row = {};
      headers.forEach((h, i) => { row[h] = (cells[i] || '').replace(/^"|"$/g, '').trim(); });
      const p = productFromRow(row, supplier);
      if (p) out.push(p);
    }
  } else {
    for (const item of parseRss(text, supplier.name)) {
      const price = parsePrice(`${item.title} ${item.snippet}`);
      out.push({ name: item.title, url: item.link, price: price ? price.value : null, currency: price ? price.currency : null, supplier: supplier.name, supplierId: supplier.id, type: supplier.type });
    }
  }

  return out.slice(0, 250);
}

export function comparePrices(products) {
  const norm = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const groups = new Map();
  for (const p of products) {
    if (!p.price) continue;
    const key = norm(p.name).slice(0, 28);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const groupsWithPrices = [...groups.entries()]
    .filter(([, arr]) => arr.length > 1)
    .map(([key, arr]) => ({
      product: arr[0].name,
      url: arr[0].url,
      options: arr.sort((a, b) => a.price - b.price),
      cheapest: arr[0],
      saving: arr.length > 1 && arr[1].price ? arr[1].price - arr[0].price : 0,
    }))
    .sort((a, b) => b.saving - a.saving)
    .slice(0, 30);
  return groupsWithPrices;
}

const PCPP_CATEGORY = new Map([
  ['cpu', 'Processors'],
  ['gpu', 'Graphics Cards'],
  ['motherboard', 'Motherboards'],
  ['ram', 'Memory'],
  ['storage', 'Storage'],
  ['ssd', 'Storage'],
  ['internal-hard-drive', 'Storage'],
  ['power-supply', 'Power Supplies'],
  ['case', 'Cases'],
  ['case-fan', 'Case Fans'],
  ['cooler', 'CPU Coolers'],
  ['monitor', 'Monitors'],
  ['keyboard', 'Keyboards'],
  ['mouse', 'Mice'],
  ['headphones', 'Headsets'],
  ['speakers', 'Speakers'],
  ['webcam', 'Webcams'],
  ['external-hard-drive', 'Storage'],
  ['optical-drive', 'Optical Drives'],
  ['ups', 'Power'],
  ['fan-controller', 'Cooling'],
  ['thermal-paste', 'Cooling'],
  ['wired-network-card', 'Networking'],
  ['wireless-network-card', 'Networking'],
  ['sound-card', 'Audio'],
  ['case-accessory', 'Cases'],
  ['os', 'Software'],
]);

export function readPcppCatalog() {
  const p = CONFIG.pcBuilderProjectDir;
  const candidates = [];
  if (p) {
    candidates.push(path.join(p, 'public', 'prices.json'));
    candidates.push(path.join(p, 'project', 'public', 'prices.json'));
  }
  candidates.push(path.join(process.cwd(), 'public', 'builder', 'prices.json'));
  for (const c of candidates) {
    try {
      const arr = JSON.parse(fs.readFileSync(c, 'utf8').replace(/^\uFEFF/, ''));
      if (!Array.isArray(arr)) continue;
      return arr
        .filter((r) => r && r.name && typeof r.price === 'number' && r.price > 0)
        .map((r) => ({
          name: String(r.name),
          url: r.url || `https://uk.pcpartpicker.com/search/?q=${encodeURIComponent(r.name)}`,
          price: r.price,
          currency: r.currency === 'GBP' ? 'GBP' : 'GBP',
          supplier: 'PCPartPicker UK',
          supplierId: 'pcpp',
          type: 'market',
          category: PCPP_CATEGORY.get(String(r.category || '')) || String(r.category || 'Components'),
          updated: r.updatedAt || '',
        }));
    } catch {}
  }
  return [];
}

export async function fetchRetailerSite(supplier) {
  const url = supplier.feedUrl || supplier.url;
  if (!url || !/^https?:/.test(url)) return [];
  const out = [];
  let html = '';
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(25000),
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36', accept: 'text/html,application/xhtml+xml,*/*' },
      redirect: 'follow',
    });
    if (res.ok) html = await res.text();
  } catch {}
  if (!html || !/<html/i.test(html.slice(0, 500))) return out;
  const priceRe = /([\u00a3€$])\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?)/g;
  const nameRe = /(?:aria-label|alt|title)="([^"]{10,140})"/g;
  const seen = new Set();
  let m;
  while ((m = nameRe.exec(html))) {
    const name = m[1].trim();
    const href = html.slice(Math.max(0, m.index - 600), m.index).match(/href="([^"]+)"/);
    if (!name || name.length < 6) continue;
    const prices = [];
    const window = html.slice(m.index, m.index + 3000);
    let pm;
    while ((pm = priceRe.exec(window))) prices.push(pm[2].replace(/,/g, ''));
    if (!prices.length) continue;
    const price = Math.min(...prices.map((x) => parseFloat(x)).filter((x) => !Number.isNaN(x)));
    const key = name.toLowerCase().slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      url: href ? new URL(href[1], url).href : url,
      price,
      currency: 'GBP',
      supplier: supplier.name,
      supplierId: supplier.id,
      type: supplier.type,
      category: supplier.category || '',
    });
    if (out.length >= 100) break;
  }
  return out;
}

export async function fetchAmazonProducts({ keywords = 'graphics card,cpu,motherboard,ssd,ram', max = 30 } = {}) {
  if (!CONFIG.amazonApiKey || !CONFIG.amazonApiSecret || !CONFIG.amazonTag) {
    return { ok: false, products: [], error: 'Amazon PA-API keys not configured (Settings).' };
  }
  try {
    const host = 'webservices.amazon.co.uk';
    const region = 'eu-west-1';
    const service = 'ProductAdvertisingAPI';
    const payload = {
      Keywords: keywords,
      Resources: ['ItemInfo.Title', 'ItemInfo.Features', 'Offers.Listings.Price', 'Offers.Listings.Price.Amount', 'Offers.Listings.Price.Currency', 'Offers.Listings.Availability'],
      SearchIndex: 'All',
      ItemCount: Math.min(max, 10),
      PartnerTag: CONFIG.amazonTag,
      PartnerType: 'Associates',
      Marketplace: 'www.amazon.co.uk',
    };
    const body = JSON.stringify(payload);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const shortDate = amzDate.slice(0, 8);
    const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    const hmac = (key, s) => crypto.createHmac('sha256', key).update(s, 'utf8').digest();
    const canonicalRequest = [
      'POST',
      '/paapi5/searchitems',
      '',
      `content-type:application/json; charset=utf-8\nhost:${host}\nx-amz-date:${amzDate}\n`,
      'content-type;host;x-amz-date',
      sha256(body),
    ].join('\n');
    const credentialScope = `${shortDate}/${region}/${service}/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256(canonicalRequest)}`;
    const kDate = hmac(`AWS4${CONFIG.amazonApiSecret}`, shortDate);
    const kRegion = hmac(kDate, region);
    const kService = hmac(kRegion, service);
    const kSigning = hmac(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
    const authorization = `AWS4-HMAC-SHA256 Credential=${CONFIG.amazonApiKey}/${credentialScope}, SignedHeaders=content-type;host;x-amz-date, Signature=${signature}`;
    const res = await fetch(`https://${host}/paapi5/searchitems`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        host,
        'x-amz-date': amzDate,
        Authorization: authorization,
      },
      body,
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.Errors?.map((e) => e.Message).join('; ') || `Amazon HTTP ${res.status}`);
    const items = data.SearchResult?.Items || [];
    const products = items.map((it) => {
      const price = it.Offers?.Listings?.[0]?.Price || {};
      const amount = price.Amount != null ? price.Amount / 100 : null;
      return {
        name: it.ItemInfo?.Title?.DisplayValue || it.ASIN || '',
        url: it.DetailPageURL || `https://www.amazon.co.uk/dp/${it.ASIN}`,
        price: amount || null,
        currency: price.Currency || 'GBP',
        supplier: 'Amazon (PA-API)',
        supplierId: 'amazon',
        type: 'market',
        category: 'Components',
        asin: it.ASIN || '',
        updated: new Date().toISOString(),
      };
    }).filter((p) => p.name && p.price);
    return { ok: true, products, error: '' };
  } catch (e) {
    return { ok: false, products: [], error: `Amazon PA-API: ${String(e?.message || e).slice(0, 120)}` };
  }
}

const PCPP_CAT_URLS = {
  cpu: 'https://uk.pcpartpicker.com/products/cpu/',
  gpu: 'https://uk.pcpartpicker.com/products/video-card/',
  motherboard: 'https://uk.pcpartpicker.com/products/motherboard/',
  ram: 'https://uk.pcpartpicker.com/products/memory/',
  storage: 'https://uk.pcpartpicker.com/products/internal-hard-drive/',
  ssd: 'https://uk.pcpartpicker.com/products/internal-hard-drive/',
  'power-supply': 'https://uk.pcpartpicker.com/products/power-supply/',
  case: 'https://uk.pcpartpicker.com/products/case/',
  'case-fan': 'https://uk.pcpartpicker.com/products/case-fan/',
  cooler: 'https://uk.pcpartpicker.com/products/cpu-cooler/',
  monitor: 'https://uk.pcpartpicker.com/products/monitor/',
  keyboard: 'https://uk.pcpartpicker.com/products/keyboard/',
  mouse: 'https://uk.pcpartpicker.com/products/mouse/',
  headphones: 'https://uk.pcpartpicker.com/products/headphones/',
  speakers: 'https://uk.pcpartpicker.com/products/speakers/',
  webcam: 'https://uk.pcpartpicker.com/products/webcam/',
  'external-hard-drive': 'https://uk.pcpartpicker.com/products/external-hard-drive/',
  'optical-drive': 'https://uk.pcpartpicker.com/products/optical-drive/',
  ups: 'https://uk.pcpartpicker.com/products/ups/',
  'fan-controller': 'https://uk.pcpartpicker.com/products/fan-controller/',
  'thermal-paste': 'https://uk.pcpartpicker.com/products/thermal-paste/',
  'wired-network-card': 'https://uk.pcpartpicker.com/products/wired-network-card/',
  'wireless-network-card': 'https://uk.pcpartpicker.com/products/wireless-network-card/',
  'sound-card': 'https://uk.pcpartpicker.com/products/sound-card/',
  'case-accessory': 'https://uk.pcpartpicker.com/products/case-accessory/',
};

async function byparrFetch(url, byparrUrl, timeoutMs = 90000) {
  const res = await fetch(byparrUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Byparr HTTP ${res.status}`);
  const data = await res.json();
  if (data.solution && data.solution.status === 200 && data.solution.response) return data.solution.response;
  throw new Error(`Byparr solution status=${data.solution && data.solution.status}`);
}

function parsePcppRows(html) {
  const rows = [...String(html || '').matchAll(/<tr class="tr__product[\s\S]*?<\/tr>/g)];
  const out = [];
  for (const m of rows) {
    const row = m[0];
    const nameWrap = row.match(/<div class="td__nameWrapper">\s*<p>(.*?)<\/p>/);
    if (!nameWrap) continue;
    const name = nameWrap[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const link = row.match(/<a href="(\/product\/[^"]+)"/);
    const priceMatch = row.match(/<td class="td__price">\s*([£€$])?([\d,]+(?:\.\d{1,2})?)/);
    let price = null;
    if (priceMatch) price = parseFloat(priceMatch[2].replace(/,/g, ''));
    if (!price) continue;
    out.push({
      name,
      url: link ? 'https://uk.pcpartpicker.com' + link[1] : '',
      price,
      currency: priceMatch && priceMatch[1] === '£' ? 'GBP' : 'GBP',
      supplier: 'PCPartPicker UK (live)',
      supplierId: 'pcpp',
      type: 'market',
      category: 'Components',
      updated: new Date().toISOString(),
    });
  }
  return out;
}

export async function scrapePcppLive({ categories = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'power-supply', 'case', 'cooler', 'monitor', 'ssd'], pages = 1, byparrUrl } = {}) {
  const b = byparrUrl || CONFIG.byparrUrl;
  const out = [];
  const fail = [];
  for (const cat of categories) {
    const base = PCPP_CAT_URLS[cat];
    if (!base) continue;
    try {
      for (let page = 0; page < pages; page++) {
        const url = page === 0 ? base : `${base}?page=${page + 1}`;
        const html = await byparrFetch(url, b);
        const rows = parsePcppRows(html);
        if (!rows.length) break;
        for (const r of rows) r.category = cat;
        out.push(...rows);
      }
    } catch (e) {
      fail.push(`${cat}: ${String(e?.message || e).slice(0, 60)}`);
    }
  }
  return { ok: out.length > 0, products: out, error: fail.length ? fail.join('; ') : '' };
}

export async function refreshAllPrices({ sources = ['suppliers', 'pcpp', 'retailers', 'amazon', 'pcpp-live'] } = {}) {
  const want = new Set(sources);
  const out = [];
  const notes = [];

  if (want.has('pcpp')) {
    const cat = readPcppCatalog();
    if (cat.length) {
      out.push(...cat);
      notes.push(`PCPartPicker UK catalog: ${cat.length} products`);
    } else {
      notes.push('PCPartPicker UK catalog: not found (run pc-builder price scrape)');
    }
  }

  if (want.has('pcpp-live')) {
    try {
      const live = await scrapePcppLive({});
      if (live.ok) {
        out.push(...live.products);
        notes.push(`PCPartPicker UK live scrape: ${live.products.length} products`);
      } else {
        notes.push(`PCPartPicker UK live scrape skipped: ${live.error || 'no products'}`);
      }
    } catch (e) {
      notes.push(`PCPartPicker UK live scrape: ${String(e?.message || e).slice(0, 80)}`);
    }
  }

  if (want.has('suppliers') || want.has('retailers')) {
    const suppliers = readSuppliers();
    for (const s of suppliers) {
      if (want.has('suppliers') && s.feedUrl && s.feedType !== 'html') {
        try {
          const rows = await fetchSupplierProducts(s);
          if (rows.length) {
            out.push(...rows);
            notes.push(`${s.name}: ${rows.length} feed products`);
          } else {
            notes.push(`${s.name}: feed returned no products`);
          }
        } catch (e) {
          notes.push(`${s.name}: ${String(e?.message || e).slice(0, 80)}`);
        }
      }
      if (want.has('retailers') && (s.feedUrl && s.feedType === 'html' || (s.url && s.feedType === 'html'))) {
        try {
          const rows = await fetchRetailerSite(s);
          if (rows.length) {
            out.push(...rows);
            notes.push(`${s.name}: ${rows.length} scraped products`);
          } else {
            notes.push(`${s.name}: site scrape returned nothing`);
          }
        } catch (e) {
          notes.push(`${s.name}: ${String(e?.message || e).slice(0, 80)}`);
        }
      }
    }
  }

  if (want.has('amazon')) {
    const amz = await fetchAmazonProducts();
    if (amz.ok) out.push(...amz.products);
    if (amz.error) notes.push(amz.error);
  }

  const deduped = dedupePrices(out);
  writePrices(deduped);
  return { products: deduped.length, raw: out.length, notes };
}

export function dedupePrices(list) {
  const seen = new Map();
  for (const p of list) {
    if (!p || !p.name) continue;
    const key = `${String(p.supplierId || '').toLowerCase()}|${String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
    const prev = seen.get(key);
    if (!prev || (p.price && (!prev.price || p.price < prev.price))) seen.set(key, p);
  }
  return [...seen.values()];
}
