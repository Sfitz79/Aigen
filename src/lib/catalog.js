import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config';

const CATALOG_DIR = path.join(process.cwd(), 'public', 'catalog');
const CATALOG_FILE = path.join(CATALOG_DIR, 'pctg-catalog.csv');

const CSV_HEADER = [
  'sku', 'name', 'category', 'brand', 'price_gbp', 'headline', 'description', 'product_url', 'stock_status', 'warranty_months',
  'cpu', 'gpu', 'ram', 'storage', 'motherboard', 'case', 'psu', 'cooling', 'specs_json', 'image_url', 'seo_title', 'seo_meta_description',
];

const CODE_NAMES = ['Aurora', 'Nebula', 'Vortex', 'Titan', 'Phantom', 'Raptor', 'Nova', 'Spectre', 'Blade', 'Storm', 'Inferno', 'Frost', 'Comet', 'Eclipse', 'Zenith'];

export function catalogFilePath() {
  return CATALOG_FILE;
}

export function catalogUrl() {
  return '/catalog/pctg-catalog.csv';
}

export function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function flatParts(selections = {}) {
  const parts = [];
  for (const [cat, val] of Object.entries(selections)) {
    const items = Array.isArray(val) ? val : val ? [val] : [];
    for (const it of items) {
      if (!it || !it.name) continue;
      parts.push({ cat, name: it.name, qty: it.qty || 1, price: parseFloat(it.price) || 0 });
    }
  }
  return parts;
}

export function buildTotal(parts) {
  return parts.reduce((s, p) => s + p.price * p.qty, 0);
}

function pick(sel, cat) {
  const v = sel[cat];
  if (Array.isArray(v)) return v[0]?.name || '';
  return v?.name || '';
}

function hashStr(s) {
  let h = 0;
  for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

function gpuSeries(name) {
  const m = String(name || '').match(/\b(rtx|rx|arc)\s*\d+\s*\w*\b/i);
  return m ? m[0].replace(/\s+/g, '').toUpperCase() : '';
}

function cpuTag(name) {
  const m = String(name || '').match(/\b(i[3-9]|ryzen\s?\d+)/i);
  return m ? m[0].replace(/\s+/g, '').toUpperCase() : '';
}

export function validateRealBuildParts(parts = []) {
  const names = parts.map((p) => String(p?.name || '')).filter(Boolean);
  const issues = [];
  const missing = ['cpu', 'gpu', 'motherboard', 'case', 'psu'];
  const seen = new Set();

  for (const p of parts) {
    const name = String(p?.name || '').trim();
    if (!name) continue;
    if (/^(n\/a|unknown|custom|placeholder|tbd|coming soon)$/i.test(name)) {
      issues.push(`Part placeholder detected: ${name}`);
    }
    if (/(fantasy|ultra.*quantum|legend.*gpu|mythic|secret|prototype|test.*pc)/i.test(name)) {
      issues.push(`Unrealistic part name: ${name}`);
    }
    if (!seen.has(name.toLowerCase())) seen.add(name.toLowerCase());
  }

  for (const cat of missing) {
    if (!parts.some((p) => String(p?.cat || '').toLowerCase() === cat)) {
      issues.push(`Missing required part category: ${cat}`);
    }
  }

  if (names.length === 0) issues.push('No parts found in build');
  if (parts.some((p) => !String(p?.name || '').trim())) issues.push('A part record is missing a name');

  return { ok: issues.length === 0, issues };
}

function tier(price) {
  if (price < 700) return 'Essentials';
  if (price < 1000) return 'Performance';
  if (price < 1500) return 'Pro';
  return 'Ultimate';
}

export function makeSku(build, parts, price, codename) {
  const sel = build?.selections || {};
  const series = gpuSeries(pick(sel, 'gpu')) || cpuTag(pick(sel, 'cpu')) || 'CUSTOM';
  const code = (codename || CODE_NAMES[hashStr(build?.id || build?.name || '') % CODE_NAMES.length]).replace(/[^a-z0-9]/gi, '').toUpperCase();
  const suffix = hashStr(`${build?.id || build?.name || ''}|${parts.map((p) => p.name).join(',')}`).toString(16).toUpperCase().slice(0, 4);
  return `PCTG-${code}-${series}-${suffix}`;
}

function fallbackIdentity(build, parts, price) {
  const sel = build?.selections || {};
  const gpu = pick(sel, 'gpu');
  const cpu = pick(sel, 'cpu');
  const code = CODE_NAMES[hashStr(build?.id || build?.name || '') % CODE_NAMES.length];
  const series = gpuSeries(gpu) || cpuTag(cpu) || 'PC';
  const t = tier(price);
  const name = `PCTechGuy ${code} ${series} ${t} Build`;
  const headline = `Custom Gaming PC — ${name}`;
  const description = parts.length
    ? `Hand-built ${t.toLowerCase()} gaming PC with ${cpu || 'a great CPU'} and ${gpu || 'a powerful GPU'}. Tested before dispatch, 2-year warranty, UK-built.`
    : 'Hand-built custom PC, tested before dispatch with a 2-year warranty.';
  return { name, headline, description };
}

async function llmIdentity(build, parts, price) {
  const sel = build?.selections || {};
  const cpu = pick(sel, 'cpu');
  const gpu = pick(sel, 'gpu');
  const ram = pick(sel, 'ram');
  const prompt = `You are the product naming specialist for PCTechGuy Online, a UK retailer that hand-builds custom gaming PCs.

Create a product listing for this custom PC:
CPU: ${cpu || 'n/a'}
GPU: ${gpu || 'n/a'}
RAM: ${ram || 'n/a'}
Price: £${price}

Reply with ONLY JSON (no markdown, no commentary):
{"name":"a brand product name, 3-5 words, MUST start with the word PCTechGuy, e.g. PCTechGuy Vortex X5","headline":"one punchy marketing headline under 12 words","description":"2-3 sentence SEO-friendly description mentioning the key components and the 2-year warranty"}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(`${CONFIG.ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: CONFIG.ollamaModel,
        prompt,
        stream: false,
        format: 'json',
        options: { temperature: 0.7, num_ctx: 4096 },
      }),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const d = await res.json();
    const parsed = JSON.parse((d.response || '').trim());
    const name = String(parsed.name || '').trim();
    if (!name) throw new Error('No name in LLM response');
    return {
      name: name.replace(/\s+/g, ' '),
      headline: String(parsed.headline || '').trim() || null,
      description: String(parsed.description || '').trim() || null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateBuildIdentity(build, parts, price) {
  try {
    const llm = await llmIdentity(build, parts, price);
    const codename = String(llm.name).replace(/^PCTechGuy\s+/i, '').trim().split(/\s+/)[0] || undefined;
    const sku = makeSku(build, parts, price, codename);
    return { ...llm, sku };
  } catch {
    const fallback = fallbackIdentity(build, parts, price);
    return { ...fallback, sku: makeSku(build, parts, price, fallback.name.replace(/^PCTechGuy\s+/i, '').trim().split(/\s+/)[0]) };
  }
}

export function buildCsvRow(build, parts, total, identity) {
  const sku = identity?.sku || build?.sku || build?.id || `PCTG-${Date.now().toString(36).toUpperCase()}`;
  const name = identity?.name || build?.productName || build?.name;
  const seriesFor = (cats) => parts.filter((p) => cats.includes(p.cat)).map((p) => `${p.name} x${p.qty}`).join(' + ');
  const cpu = parts.find((p) => p.cat === 'cpu')?.name || '';
  const gpu = parts.find((p) => p.cat === 'gpu')?.name || '';
  const memory = seriesFor(['ram']);
  const storage = seriesFor(['ssd', 'storage']);
  const motherboard = parts.find((p) => p.cat === 'motherboard')?.name || '';
  const caseName = parts.find((p) => p.cat === 'case')?.name || '';
  const psu = parts.find((p) => p.cat === 'psu')?.name || '';
  const cooling = seriesFor(['cooler', 'case-fan']);
  return [
    sku,
    name,
    'Custom PC',
    'PCTechGuy',
    String(build?.price || Math.ceil(total * 1.03)),
    identity?.headline || build?.headline || `Custom Gaming PC — ${name}`,
    identity?.description || build?.description || '',
    'https://pctechguy.app',
    'in_stock',
    '2 years',
    cpu,
    gpu,
    memory,
    storage,
    motherboard,
    caseName,
    psu,
    cooling,
    JSON.stringify(parts.map((p) => ({ part: p.name, category: p.cat, qty: p.qty, price: p.price }))),
    build?.imageUrl || '',
    '',
    '',
  ];
}

export function toCsv(rows) {
  return rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
}

export function readCatalog() {
  if (!fs.existsSync(CATALOG_FILE)) return [];
  return fs
    .readFileSync(CATALOG_FILE, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(1);
}

export function upsertCatalogRow(rowValues) {
  fs.mkdirSync(CATALOG_DIR, { recursive: true });
  const line = toCsv([rowValues]);
  const rows = readCatalog();
  const sku = String(rowValues[0] || '');
  const idx = sku ? rows.findIndex((r) => r.split(',')[0] === sku) : -1;
  let added = false;
  if (idx >= 0) rows[idx] = line;
  else { rows.push(line); added = true; }
  fs.writeFileSync(CATALOG_FILE, toCsv([CSV_HEADER]) + '\r\n' + rows.join('\r\n') + '\r\n', 'utf8');
  return { added, rowCount: rows.length };
}
