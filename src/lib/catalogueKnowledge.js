import fs from 'node:fs';
import path from 'node:path';
import { dataFile } from './config.js';
import { readState, writeState } from './store.js';
import { readCatalogue } from './catalogue.js';
import { liveComponents, BUILD_CATEGORIES } from './catalogueBuild.js';
import { shopifyConfigurationStatus } from './shopify.js';

/**
 * LIVE PRICING / CATALOGUE KNOWLEDGE.
 *
 * Aigen's product knowledge has two authoritative sources:
 *   - PcBuilder (https://pctechguy.app) for in-stock component prices, stock and
 *     the live quote policy used by the configurator.
 *   - The Shopify store for the actual published catalogue, variant prices,
 *     SKUs and availability.
 *
 * Everything else in the Brand Brain is voice, strategy or history. Hardcoded
 * prices in older briefs are NOT authoritative. This module writes a compact
 * snapshot that brandContext() injects into every generator and the Genie, and
 * exposes a refresh function used by /api/knowledge/catalogue and the
 * sync_catalogue_knowledge Genie tool.
 *
 * The snapshot is written to durable state (Neon when configured) and to a
 * runtime file so the synchronous context reader never makes a network call.
 * A failed refresh never overwrites a previously good snapshot with emptiness.
 */

export const CATALOGUE_KNOWLEDGE_KEY = 'catalogue-knowledge';
export const BUILDER_CATALOGUE_URL = 'https://pctechguy.app/builder/catalog';

const LOCAL_FILE = dataFile('catalogue-knowledge.json');
const SEED_FILE = path.join(process.cwd(), 'public', 'content', 'catalogue-knowledge.json');

function readDoc(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function writeDoc(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
}

/** Last successful snapshot. Never performs I/O beyond a local file read. */
export function readCatalogueKnowledge() {
  return readDoc(LOCAL_FILE, null) ?? readDoc(SEED_FILE, null) ?? null;
}

function gbp(value) {
  const n = Number(value);
  return Number.isFinite(n) ? `£${n.toFixed(2)}` : 'price to confirm';
}

function normaliseComponents(catalogue) {
  const out = {};
  for (const category of BUILD_CATEGORIES) {
    const parts = Array.isArray(catalogue?.[category]) ? catalogue[category] : [];
    out[category] = parts
      .filter((p) => Number(p.stock) > 0 && Number(p.price) > 0)
      .map((p) => ({ id: p.id, name: p.label || p.name || '', price: Number(p.price), stock: Number(p.stock) }))
      .sort((a, b) => a.price - b.price);
  }
  return out;
}

function normaliseProducts(nodes) {
  return (Array.isArray(nodes) ? nodes : []).map((p) => ({
    id: p.id || '',
    title: String(p.title || ''),
    handle: String(p.handle || ''),
    status: String(p.status || ''),
    url: p.onlineStoreUrl || (p.handle ? `https://pctechguyonline.myshopify.com/products/${p.handle}` : ''),
    updatedAt: p.updatedAt || '',
    tags: Array.isArray(p.tags) ? p.tags.filter((t) => /aigen-manual-price|pc-builder-price-linked|pricing-review-required/i.test(String(t))) : [],
    variants: (p.variants?.nodes || []).map((v) => ({
      id: v.id || '',
      title: String(v.title || ''),
      sku: String(v.sku || ''),
      price: Number(v.price),
    })),
  }));
}

/**
 * Pull both sources and publish a new snapshot. Returns { ok, summary, errors }.
 * If neither source yields data, the previous snapshot is left untouched.
 */
export async function refreshCatalogueKnowledge() {
  const errors = [];
  let components = {};
  let products = [];
  let shopifyDomain = '';
  let shopifyTruncated = false;

  try {
    components = normaliseComponents(await liveComponents());
  } catch (error) {
    errors.push(`PcBuilder: ${String(error?.message || error).slice(0, 300)}`);
  }

  try {
    const status = shopifyConfigurationStatus();
    shopifyDomain = status.domain || '';
    if (!status.configured) {
      errors.push(`Shopify: ${status.error || 'not configured'}`);
    } else {
      // Shopify returns 50 products per page. Walk up to five pages so the
      // knowledge snapshot is a useful catalogue, not just page one, and say
      // plainly when more remain.
      let after = null;
      for (let page = 0; page < 5; page += 1) {
        const data = await readCatalogue({ after, search: 'status:active' });
        products.push(...normaliseProducts(data?.products?.nodes));
        const info = data?.products?.pageInfo;
        if (!info?.hasNextPage || !info?.endCursor) break;
        after = info.endCursor;
        if (page === 4) shopifyTruncated = true;
      }
    }
  } catch (error) {
    errors.push(`Shopify: ${String(error?.message || error).slice(0, 300)}`);
  }

  const componentCount = Object.values(components).reduce((sum, list) => sum + list.length, 0);
  if (!componentCount && !products.length) {
    return {
      ok: false,
      error: errors.join('; ') || 'Neither PcBuilder nor Shopify returned catalogue data.',
      errors,
      snapshot: readCatalogueKnowledge(),
    };
  }

  const allPrices = [
    ...Object.values(components).flatMap((list) => list.map((p) => p.price)),
    ...products.flatMap((p) => p.variants.map((v) => v.price).filter((n) => Number.isFinite(n) && n > 0)),
  ];
  const snapshot = {
    key: CATALOGUE_KNOWLEDGE_KEY,
    updatedAt: new Date().toISOString(),
    currency: 'GBP',
    sources: {
      pcBuilder: BUILDER_CATALOGUE_URL,
      shopify: shopifyDomain || 'not connected',
    },
    components,
    products,
    summary: {
      activeProducts: products.length,
      shopifyTruncated,
      componentCount,
      lowestPrice: allPrices.length ? Math.min(...allPrices) : null,
      highestPrice: allPrices.length ? Math.max(...allPrices) : null,
    },
    errors,
  };

  await writeState(CATALOGUE_KNOWLEDGE_KEY, snapshot);
  try {
    writeDoc(LOCAL_FILE, snapshot);
  } catch {
    // Durable state is the source of truth on Vercel; the local file is a cache.
  }

  return { ok: true, snapshot, summary: snapshot.summary, errors };
}

/** Compact, synchronous prompt block for brandContext() and the Genie. */
export function catalogueKnowledgeContext({ maxProducts = 24 } = {}) {
  const snapshot = readCatalogueKnowledge();
  if (!snapshot?.updatedAt) return '';

  const parts = [
    '\n\n=== LIVE CATALOGUE & PRICING (AUTHORITATIVE — sourced from Shopify and PcBuilder) ===',
    `Refreshed ${snapshot.updatedAt}. Currency GBP. Shopify store: ${snapshot.sources?.shopify || 'not connected'}. Component source: ${snapshot.sources?.pcBuilder || BUILDER_CATALOGUE_URL}.`,
  ];

  const products = Array.isArray(snapshot.products) ? snapshot.products : [];
  if (products.length) {
    const truncation = snapshot.summary?.shopifyTruncated ? ' (first 250; more pages exist — confirm exact availability live)' : '';
    parts.push(`Shopify active catalogue (${products.length} products${truncation}${products.length > maxProducts ? `, showing ${maxProducts}` : ''}):`);
    for (const p of products.slice(0, maxProducts)) {
      const variants = (p.variants || []).slice(0, 3).map((v) => `${v.title || 'Standard'}: ${gbp(v.price)}${v.sku ? ` (SKU ${v.sku})` : ''}`).join('; ');
      const flags = (p.tags || []).length ? ` [${p.tags.join(', ')}]` : '';
      parts.push(`- ${p.title || p.handle} — ${variants || 'price to confirm'}${flags}${p.url ? ` — ${p.url}` : ''}`);
    }
  }

  const components = snapshot.components || {};
  const ranges = BUILD_CATEGORIES.map((category) => {
    const list = components[category] || [];
    if (!list.length) return null;
    return `- ${category}: ${list.length} in stock, ${gbp(list[0].price)}–${gbp(list[list.length - 1].price)}`;
  }).filter(Boolean);
  if (ranges.length) {
    parts.push(`PcBuilder in-stock component ranges (live prices):\n${ranges.join('\n')}`);
  }

  parts.push(
    'RULES: Quote only prices and specifications present in this snapshot or confirmed live by the Shopify/PcBuilder tools. Treat older hardcoded prices as superseded. If a product or price is missing, say it must be confirmed from the live catalogue. A product tagged aigen-manual-price has an owner-approved manual price; a product tagged pc-builder-price-linked is priced from its saved component configuration.',
  );

  if ((snapshot.errors || []).length) {
    parts.push(`Source warnings on last refresh: ${snapshot.errors.join('; ')}`);
  }
  return parts.join('\n');
}
