import fs from 'node:fs';
import { CONFIG, dataDir, dataFile } from './config.js';
import path from 'node:path';
import crypto from 'node:crypto';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 aigen-studio/1.0';

// Local parts image database: top-100 per category sourced from PCPartPicker
// product shots (public/parts-images/<category>/<file> + index.json). This is
// the authoritative, brand-safe library of what the builder actually sells.
let partsIndexCache = null;
function partsIndex() {
  if (partsIndexCache) return partsIndexCache;
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), 'public', 'parts-images', 'index.json'), 'utf8');
    const j = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (j && j.parts) {
      partsIndexCache = Object.values(j.parts);
      return partsIndexCache;
    }
  } catch (e) {
    console.error('[buildRef] parts DB read failed:', e?.message);
  }
  return [];
}

/**
 * Look up a local part product image by fuzzy model/brand text. Returns the
 * local URL under /parts-images when matched. Falls back through category:
 * cpu, gpu, motherboard, ram, storage, psu, case, cooler.
 */
export function lookupPartImage(query, categoryHint = '') {
  const q = String(query || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!q) return null;
  const d = partsIndex();
  if (!d.length) return null;
  const toks = q.split(' ').filter((t) => t.length > 2);
  if (!toks.length) return null;

  let best = null;
  let bestScore = 0;
  for (const p of d) {
    if (categoryHint && p.category !== categoryHint) continue;
    if (p.category === 'case') continue; // cases here are empty product shots
    const aliases = Array.isArray(p.aliases) && p.aliases.length ? p.aliases : [p.name || ''];
    let hits = 0;
    let weight = 0;
    for (const a of aliases) {
      const norm = String(a || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        if (!norm.includes(t)) continue;
        hits++;
        weight += t.length >= 5 ? 2 : 1;
      }
      if (hits === toks.length) break;
    }
    if (hits === 0) continue;
    // Strong bias: the more of the query matched, the better. Divisor only
    // slightly penalises long product names so short queries (e.g. "RTX
    // 5070") still beat the gate while weak partials don't.
    const completeness = hits / toks.length;
    const score = weight * (0.5 + completeness) / Math.sqrt((p.name || '').split(/\s+/).filter(Boolean).length + 2);
    if (score > bestScore) {
      bestScore = score;
      best = { ...p, matchScore: score, localUrl: p.localUrl || `/parts-images/${p.category}/${p.file}` };
    }
  }
  if (!best || bestScore < 0.9) return null;
  return best;
}

// Hosts that reliably hold real, complete-build photos (not magazine renders
// or empty-case product shots). Used to rank candidates, high first.
const BUILD_HOST_SCORE = [
  [/^i\.redd\.it$/i, 20],
  [/^preview\.redd\.it$/i, 18],
  [/imgur/i, 16],
  [/builds\.gg/i, 15],
  [/pcpartpicker/i, 14],
  [/^i\.pinimg\.com$/i, 8],
  [/cdn\.discordapp/i, 12],
  [/images\.unsplash/i, 5],
];

// Manufacturer / shop domains that produce empty-case catalogue renders — drop
// these outright so we never refine from an empty chassis.
const EMPTY_CASE_HOST = /(corsair\.com|nzxt\.com|lian-li|lianli|fractal-design|bequiet|thermaltake\.com|deepcool|phanteks|montech|msi\.com|gigabyte|ocz|evga\.com|asus\.com|overclockers|scan\.co\.uk|amazon\.)/i;
// Domains whose "build" images are almost always fantasy/aesthetic renders.
const FANTASY_HOST = /(wallpaper|wallpapers|wallhaven|deviantart|artstation|behance|dribbble|baidu|pinterest|pins)/i;

function hostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function scoreCandidate(img) {
  const h = hostname(img.murl || img.turl);
  if (!h) return 0;
  if (EMPTY_CASE_HOST.test(h)) return 0;
  if (FANTASY_HOST.test(h)) return 2;
  let s = 0;
  for (const [re, score] of BUILD_HOST_SCORE) {
    if (re.test(h)) s += score;
  }
  if (s === 0) s = 6;
  if (/photo|380x\d|\.png|\.jpg|\.jpeg|\.webp/i.test(img.murl)) s += 1;
  return s;
}

// Pre-primed library of real case "build" reference photos (ComfyUI input dir
// + .local/case-build-refs.json). Built once by priming all 94 builder cases so
// renders never need a live image search — the exact case photo is already on
// disk and the IPAdapter reference workflow is gated to it, so the case
// style/shape/format is inherited as-is instead of being re-invented.
let caseLib = null;
function readCaseLibrary() {
  if (caseLib) return caseLib;
  try {
    const p = dataFile('case-build-refs.json');
    if (fs.existsSync(p)) caseLib = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    console.error('[buildRef] case library read failed:', e?.message);
  }
  return caseLib || {};
}
const comfyInputFromModels = (modelsDir) => String(modelsDir || '').replace(/[\\/]+models[\\/]*$/, '') + '/input';

export async function searchBuildReferenceImages(caseModel, { maxResults = 10 } = {}) {
  const model = String(caseModel || '').trim();
  if (!model) return [];
  const q = encodeURIComponent(`"${model}" PC build -case -empty -fan`);
  const res = await fetch(`https://www.bing.com/images/search?q=${q}&form=HDRSC2`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.7' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Bing image search HTTP ${res.status}`);
  const html = await res.text();
  const blocks = html.match(/class="iusc"[^>]*\sm="([^"]+)"/g) || [];
  const out = [];
  for (const b of blocks) {
    const m = b.match(/m="([^"]+)"/);
    if (!m) continue;
    try {
      const j = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
      if (j && j.murl) {
        out.push({ murl: j.murl, turl: j.turl || '', page: j.purl || '', title: j.t || '' });
      }
    } catch {}
  }
  return out
    .map((img) => ({ ...img, score: scoreCandidate(img) }))
    .filter((img) => img.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Number(maxResults) || 10);
}

async function downloadImage(url, destPath) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Image download HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 20000) throw new Error('Image too small to be a real photo.');
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buf);
  return destPath;
}

/**
 * Best-effort: find a REAL photo of a complete build in this case, download it
 * and upload it into ComfyUI's input dir so the img2img refine workflow can
 * preserve the true internal component layout (mainboard, GPU, RAM, cables)
 * instead of generating a hallucinated interior from a text prompt.
 *
 * @param {string} caseModel  real case model, e.g. "Fractal Design North"
 * @returns {Promise<{filename: string, source: string, width: number, height: number}|null>}
 */
export async function fetchCaseBuildReference(caseModel) {
  const model = String(caseModel || '').trim();
  if (!model) return null;
  // LOCAL LIBRARY FIRST (gating): if this case's build photo was pre-primed
  // into ComfyUI's input dir, use it directly — zero live search, and the
  // case shape is guaranteed to be the real product photo we curated.
  const lib = readCaseLibrary();
  const nameKey = model.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const libEntry = lib[nameKey] || lib[String(caseModel).toLowerCase()];
  if (libEntry && libEntry.filename) {
    const inputDir = comfyInputFromModels(CONFIG.comfyModelsDir);
    if (fs.existsSync(path.join(inputDir, libEntry.filename))) {
      return { filename: libEntry.filename, source: libEntry.source || `case-lib:${nameKey}`, private: true };
    }
  }
  // Fall back to a live Bing image search for cases outside the built library.
  let results;
  try {
    results = await searchBuildReferenceImages(model);
  } catch {
    return null;
  }
  if (!results.length) return null;

  let lastErr = null;
  for (const img of results.slice(0, 5)) {
    const tmp = path.join(dataDir(), 'tmp', `case-ref-${crypto.randomBytes(4).toString('hex')}.jpg`);
    try {
      await downloadImage(img.murl, tmp);
      const filename = `${model.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-build.jpg`;
      const form = new FormData();
      const body = fs.readFileSync(tmp);
      form.append('image', new Blob([body.buffer], { type: 'image/jpeg' }), filename);
      form.append('overwrite', 'true');
      const up = await fetch(`${CONFIG.comfyUrl}/api/upload/image`, { method: 'POST', body: form, signal: AbortSignal.timeout(30000) });
      if (!up.ok) throw new Error(`ComfyUI upload HTTP ${up.status}`);
      const meta = await up.json();
      fs.rmSync(tmp, { force: true });
      return { filename: meta.name || filename, source: img.murl, page: img.page || '' };
    } catch (e) {
      lastErr = String(e?.message || e);
      fs.rmSync(tmp, { force: true });
    }
  }
  if (lastErr) console.error('[buildRef] all candidates failed:', lastErr);
  return null;
}