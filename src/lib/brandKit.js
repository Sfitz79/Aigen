import fs from 'node:fs';
import path from 'node:path';
import { makeDurable } from './durable.js';
import { dataFile, ensureDir } from './config.js';

// ── Brand Kit ────────────────────────────────────────────────────────────────
// A structured store of brand assets (logos, images, taglines, hashtags,
// styles, overlays and scenario templates) organised per business vertical:
//   retail   — custom gaming / productivity PCs, parts, builds
//   services — consultations, repairs, upgrades, system builds for customers
//   b2b      — CrimsonCore OS, PCTG Optimizer Pro, trade / business clients
//
// The whole kit is injected into brandContext() so every generator and the
// brand-proofing layer can reach the right logo, tagline, hashtags, style and
// scenario template for the vertical it is creating content for. Scenario
// templates are the Boss's saved "canvas" layouts (post / poster / video /
// advert / carousel / story / email / website) that the Genie overlays onto
// media projects. Every asset carries a `note` — the Boss's comment on what
// the item is to be used for.

// The bundled kit. This is the SEED and the fallback, not the write target:
// public/ is read-only on Vercel, which is why the durable store exists. Keeping
// the read path pointed at dataFile() alone would silently serve brandKitDefaults()
// on every cold start and lose the Boss's taglines, styles and scenario templates.
const BUNDLED_KIT_FILE = path.join(process.cwd(), 'public', 'content', 'brand-kit.json');
const BRAND_KIT_FILE = dataFile('brand-kit.json');
ensureDir(path.dirname(BRAND_KIT_FILE));

function readKitFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

const brandKitStore = makeDurable({
  key: 'brand-kit',
  readLocal: () => {
    // Post-mutation local copy wins; otherwise the bundled real kit; otherwise
    // the defaults. Never silently blank.
    return readKitFile(BRAND_KIT_FILE) || readKitFile(BUNDLED_KIT_FILE);
  },
  writeLocal: (value) => {
    try {
      fs.writeFileSync(BRAND_KIT_FILE, JSON.stringify(value, null, 2), 'utf8');
    } catch {
      /* surfaced by flush() via /api/health/storage */
    }
  },
  seed: brandKitDefaults,
});

export async function primeBrandKit() {
  return brandKitStore.prime();
}

export async function flushBrandKit() {
  return brandKitStore.flush();
}

export const BRAND_KIT_CATEGORIES = ['logos', 'images', 'taglines', 'hashtags', 'styles', 'overlays', 'scenarios'];

export const BRAND_KIT_SCENARIO_FORMATS = ['post', 'poster', 'video', 'advert', 'carousel', 'story', 'email', 'website'];

export const BRAND_KIT_VERTICALS = [
  { id: 'retail', name: 'Retail', description: 'Custom gaming & productivity PCs, components, build-to-order, parts sales' },
  { id: 'services', name: 'Services', description: 'Consultations, repairs, upgrades, health checks, system repurposing' },
  { id: 'b2b', name: 'B2B', description: 'CrimsonCore OS, trade & business clients, bulk / office systems' },
];

export function brandKitDefaults() {
  const verticals = {};
  for (const v of BRAND_KIT_VERTICALS) {
    verticals[v.id] = { id: v.id, name: v.name, description: v.description, assets: {} };
    for (const c of BRAND_KIT_CATEGORIES) verticals[v.id].assets[c] = [];
  }
  return { version: 1, updatedAt: null, verticals };
}

export function readBrandKit() {
  try {
    const d = brandKitStore.read();
    if (!d || typeof d !== 'object' || !d.verticals) return brandKitDefaults();
    // Guarantee every vertical + category exists so older files don't break the UI
    const base = brandKitDefaults();
    for (const v of BRAND_KIT_VERTICALS) {
      const existing = d.verticals[v.id];
      if (existing) {
        base.verticals[v.id] = {
          id: v.id,
          name: existing.name || v.name,
          description: existing.description ?? v.description,
          assets: {},
        };
        for (const c of BRAND_KIT_CATEGORIES) {
          base.verticals[v.id].assets[c] = Array.isArray(existing.assets?.[c]) ? existing.assets[c] : [];
        }
      }
    }
    base.version = d.version || 1;
    base.updatedAt = d.updatedAt || null;
    return base;
  } catch {
    return brandKitDefaults();
  }
}

export function writeBrandKit(kit) {
  const out = { ...kit, updatedAt: new Date().toISOString() };
  // Sync write, durable write queued. Callers that mutate must await
  // flushBrandKit() before responding or the kit can be lost on a cold start.
  brandKitStore.write(out);
  return out;
}

export function assetId(kind) {
  return `bk-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function addBrandAsset({ vertical, kind, name = '', text = '', note = '', url = '', mimeType = '', size = 0, format = '' }) {
  const kit = readBrandKit();
  const v = kit.verticals[vertical];
  if (!v) throw new Error(`Unknown vertical: ${vertical}`);
  if (!BRAND_KIT_CATEGORIES.includes(kind)) throw new Error(`Unknown category: ${kind}`);
  const defaultName = kind === 'scenarios' ? (name || text || 'Untitled scenario').slice(0, 40) : kind === 'taglines' || kind === 'hashtags' || kind === 'styles' ? (text || '').slice(0, 40) : url.split('/').pop() || 'asset';
  const item = {
    id: assetId(kind),
    kind,
    name: name || defaultName,
    text,
    note: note || '',
    url,
    mimeType: mimeType || '',
    size: size || 0,
    ...(kind === 'scenarios' ? { format: format || 'post' } : {}),
    addedAt: new Date().toISOString(),
  };
  v.assets[kind].push(item);
  writeBrandKit(kit);
  return item;
}

export function updateBrandAsset(vertical, kind, id, patch = {}) {
  const kit = readBrandKit();
  const v = kit.verticals[vertical];
  if (!v || !v.assets[kind]) throw new Error(`Unknown vertical/category: ${vertical}/${kind}`);
  const item = v.assets[kind].find((a) => a.id === id);
  if (!item) return { ok: false, error: `No ${kind} asset with id ${id}` };
  if (typeof patch.name === 'string') item.name = patch.name.trim() || item.name;
  if (typeof patch.note === 'string') item.note = patch.note.trim();
  if (typeof patch.text === 'string') item.text = patch.text.trim();
  if (kind === 'scenarios' && typeof patch.format === 'string' && patch.format.trim()) {
    item.format = BRAND_KIT_SCENARIO_FORMATS.includes(patch.format) ? patch.format : item.format;
  }
  writeBrandKit(kit);
  return { ok: true, item };
}

export function removeBrandAsset(vertical, kind, id) {
  const kit = readBrandKit();
  const v = kit.verticals[vertical];
  if (!v || !v.assets[kind]) return { ok: false };
  const before = v.assets[kind].length;
  v.assets[kind] = v.assets[kind].filter((a) => a.id !== id);
  if (v.assets[kind].length === before) return { ok: false };
  writeBrandKit(kit);
  return { ok: true };
}

export function updateBrandVertical(vertical, patch) {
  const kit = readBrandKit();
  const v = kit.verticals[vertical];
  if (!v) throw new Error(`Unknown vertical: ${vertical}`);
  if (typeof patch.name === 'string' && patch.name.trim()) v.name = patch.name.trim();
  if (typeof patch.description === 'string') v.description = patch.description.trim();
  writeBrandKit(kit);
  return v;
}

export function brandKitContext(vertical = null) {
  const kit = readBrandKit();
  const lines = [];
  const ids = vertical ? [vertical] : BRAND_KIT_VERTICALS.map((v) => v.id);
  for (const vid of ids) {
    const v = kit.verticals[vid];
    if (!v) continue;
    const logos = v.assets.logos || [];
    const images = v.assets.images || [];
    const taglines = v.assets.taglines || [];
    const hashtags = v.assets.hashtags || [];
    const styles = v.assets.styles || [];
    const overlays = v.assets.overlays || [];
    const scenarios = v.assets.scenarios || [];
    if (!logos.length && !images.length && !taglines.length && !hashtags.length && !styles.length && !overlays.length && !scenarios.length) continue;
    lines.push(`[${v.name}${v.description ? ` — ${v.description}` : ''}]`);
    if (taglines.length) lines.push(`  Taglines: ${taglines.map((t) => t.text).filter(Boolean).join(' · ')}`);
    if (hashtags.length) lines.push(`  Hashtags: ${hashtags.map((h) => h.text).filter(Boolean).join(' ')}`);
    if (styles.length) lines.push(`  Style: ${styles.map((s) => s.text || s.name).filter(Boolean).join(' | ')}`);
    if (logos.length) lines.push(`  Logos: ${logos.map((l) => l.url || l.name).filter(Boolean).join(', ')}`);
    if (images.length) lines.push(`  Images: ${images.map((i) => i.url || i.name).filter(Boolean).join(', ')}`);
    if (overlays.length) lines.push(`  Overlays: ${overlays.map((o) => o.url || o.name).filter(Boolean).join(', ')}`);
    if (scenarios.length) lines.push(`  Scenario templates: ${scenarios.map((s) => `${s.name}${s.format ? ` (${s.format})` : ''}`).filter(Boolean).join(', ')}`);
  }
  if (!lines.length) return '';
  return `\n\n=== BRAND KIT (per-vertical branding assets the Boss has stored) ===
Use the taglines, hashtags, styles and visual assets below for the matching vertical. If the request is about any of these sides of the business, prefer these over generic brand guidance. Scenario templates are the Boss's saved canvas layouts — fetch one (see scenarioContext / brand_kit tool) and overlay it onto media projects (posters, videos, adverts, social posts) for that vertical.\n${lines.join('\n')}`;
}

// Compact list of every saved scenario template so the Genie knows they exist
// and can fetch/reference them. This is deliberately short to fit in prompts.
export function scenarioContext(vertical = null) {
  const kit = readBrandKit();
  const out = [];
  const ids = vertical ? [vertical] : BRAND_KIT_VERTICALS.map((v) => v.id);
  for (const vid of ids) {
    const v = kit.verticals[vid];
    const all = (v?.assets?.scenarios || []).filter((s) => s && (s.name || s.text));
    if (!all.length) continue;
    out.push(`${v.name}: ${all.map((s) => `"${s.name}"${s.format ? ` [${s.format}]` : ''}`).join(', ')}`);
  }
  if (!out.length) return '';
  return `\n\n=== SCENARIO TEMPLATES (Boss's saved canvas layouts — apply these to media projects) ===
${out.join('\n')}`;
}

// Pull one scenario template by name (optionally scoped to a vertical). Returns
// the full template body (name, format, text, note) for the Genie to overlay
// onto a media project.
export function getBrandScenario({ vertical = null, name = '' } = {}) {
  const kit = readBrandKit();
  const ids = vertical ? [vertical] : BRAND_KIT_VERTICALS.map((v) => v.id);
  const needle = String(name || '').trim().toLowerCase();
  if (!needle) return { ok: false, error: 'Provide a scenario template name.' };
  for (const vid of ids) {
    const v = kit.verticals[vid];
    for (const s of v?.assets?.scenarios || []) {
      if (String(s.name || '').toLowerCase() === needle || String(s.text || '').toLowerCase().includes(needle)) {
        return { ok: true, scenario: { id: s.id, name: s.name, format: s.format || 'post', text: s.text || '', note: s.note || '', vertical: vid, verticalName: v.name } };
      }
    }
  }
  return { ok: false, error: `No scenario template matches "${name}". ${scenarioContext(vertical) || 'No scenario templates saved yet — add some in Brand Brain → Brand Kit.'}` };
}