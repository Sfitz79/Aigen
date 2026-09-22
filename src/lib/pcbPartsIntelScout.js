/**
 * pcbPartsIntelScout.js — AI Builder parts-intelligence scout worker.
 *
 * Maintains product knowledge for the AI Builder's component catalogue:
 *  - which parts are discontinued / superseded / in stock or spotty in the UK,
 *  - brand-level price-to-performance and reliability guidance (AMD vs Intel,
 *    NVIDIA vs AMD GPUs, PSU brands, memory/SSD brands),
 *  - reference image guidance so the build mockup generator renders TRUE to
 *    the actual product (case form factor, panel, fan layout, GPU shroud),
 *    instead of the invented towers artists' models fall back on.
 *
 * Records:
 *   { id, name, category, brand, status: 'available'|'superseded'|'restock'|'brand-note'|'image-ref',
 *     imageHint (visual traits for accurate renders), notes, url, at }
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  stateFile, readState, writeState, norm, id, cleanPriority, wrap,
  researchRound, mergeRecords, pushLog, writeMarkdown,
} from './pcbScoutCore.js';

const STATE = stateFile('pcb-parts-intel-scout.json');
const MD = () => path.join(process.cwd(), 'docs', 'pcb-parts-intel-scout.md');
const MAX_RECORDS = 200;

const QUERIES = [
  'discontinued AMD CPU models 2026 superseded replacement UK',
  'RTX 5000 series discontinued RTX 4000 superseded stock 2026',
  'PSU brands reliability tier list 2026 UK',
  'RAM SSD best brands reliability 2026 price performance',
  'graphics card reference design photos triple fan cooler shroud 2026',
  'PC case popular models tempered glass airflow photo 2026',
];

const SYSTEM = `You are the PCTechGuy parts-intelligence scout — a component-market product researcher who keeps the AI Builder's catalogue knowledge accurate: availability, supersession, brand reliability and TRUE visual references for rendering.

Rules:
- Base everything on the supplied web search results. NEVER invent part names, stock states or reliability claims.
- UK English, GBP. Distinguish clearly:
  * type "available" = genuinely current/stocked,
  * type "superseded" = old model now replaced (note replacement),
  * type "restock" = currently hard to get in the UK,
  * type "brand-note" = brand-level price/perf/reliability guidance,
  * type "image-ref" = a concrete VISUAL spec of a product class used by the image generator (form factor, panel, fan count, cooler shroud) — output under imageHint.
- imageHint MUST describe only what is true of the product class (e.g. "dual-chamber mid-tower, tempered glass, 3x120mm ARGB front fans, vertical GPU"). No invented models.
- Output ONLY JSON: {"records":[{"name":"<real part or part class>","category":"gpu|cpu|motherboard|ram|storage|psu|case|cooler|brand","brand":"<brand if any>","status":"available|superseded|restock|brand-note|image-ref","imageHint":"<visual traits for accurate image renders, if relevant>","replacement":"<superseding part, if superseded>","notes":"<1-2 sentences: price/perf, reliability, or availability>","reliability":"<praise|concern|mixed|verify>","url":"<source>"}]} — up to 6 records.`;

function shapePrompt({ query, results }) {
  const block = results
    .map((r, i) => `${i + 1}. ${r.title}\nURL: ${r.url}\n${(r.snippet || '').slice(0, 300)}`)
    .join('\n\n')
    .slice(0, 9000);
  return `PARTS INTELLIGENCE research for the AI Builder (query: "${query}").

SEARCH RESULTS:
${block || '(no results)'}

Output only the JSON records array as called for.`;
}

function blind(rec, now) {
  const status = ['available', 'superseded', 'restock', 'brand-note', 'image-ref'].includes(String(rec.status || '').toLowerCase())
    ? String(rec.status).toLowerCase()
    : 'brand-note';
  return {
    id: id(`part:${status}:${norm(rec.name)}`),
    name: wrap(rec.name, 120),
    category: wrap(rec.category, 40) || 'component',
    brand: wrap(rec.brand, 60) || '',
    status,
    imageHint: wrap(rec.imageHint, 240),
    replacement: wrap(rec.replacement, 100),
    notes: wrap(rec.notes, 260),
    reliability: ['praise', 'concern', 'mixed'].includes(String(rec.reliability || '').toLowerCase()) ? String(rec.reliability).toLowerCase() : 'verify',
    url: wrap(rec.url, 240),
    at: now,
    priority: cleanPriority(rec.priority),
  };
}

function render(r) {
  return (
    `### [${String(r.status).toUpperCase()}${r.brand ? ` · ${r.brand}` : ''}] ${r.name} (${r.category})\n` +
    (r.replacement ? `- Replaces/superseded by: ${r.replacement}\n` : '') +
    (r.notes ? `- Notes: ${r.notes}\n` : '') +
    (r.reliability !== 'verify' ? `- Reliability: ${r.reliability}\n` : '') +
    (r.imageHint ? `- Image render reference: ${r.imageHint}\n` : '') +
    (r.url ? `- Source: ${r.url}\n` : '')
  );
}

export async function runPcbPartsIntelScout() {
  const st = readState(STATE());
  const runCount = Number(st.runCount || 0);
  const { query, payload } = await researchRound({
    queries: QUERIES,
    system: SYSTEM,
    shapePrompt,
    runCount,
  });

  const now = new Date().toISOString();
  const raw = Array.isArray(payload?.records) ? payload.records : [];
  const parts = raw.map((r) => blind(r, now)).filter((r) => r.name);
  const { fresh, merged } = mergeRecords(st, 'records', parts, { max: MAX_RECORDS, keyFn: (r) => r.name });

  const updated = {
    ...st,
    updatedAt: now,
    runCount: runCount + 1,
    lastQuery: query,
    lastRun: { query, generated: fresh.length, total: merged.length },
    records: merged,
  };
  pushLog(updated, { query, generated: fresh.length, total: merged.length });
  writeState(STATE(), updated);
  writeMarkdown(MD(), updated, {
    title: 'PCTG AI Builder — Parts Intelligence Scout (availability · supersession · brands · render references)',
    sectionHead: 'Parts & Render Intel on File',
    renderRecord: render,
  });

  return {
    status: fresh.length ? 'ok' : 'done',
    query,
    generated: fresh.length,
    total: merged.length,
    note: fresh.length
      ? `Parts-intel scout: "${query}" → ${fresh.length} new record(s) (${merged.length} on file).`
      : `Parts-intel scout: "${query}" → no new records (${merged.length} on file).`,
  };
}

export function readPcbPartsIntelScout() {
  return readState(STATE());
}

/**
 * The render-traits surfaced to the image generator: { part -> imageHint } map,
 * so a mockup built from a real case/GPU/cooler renders that product's true
 * visual layout (glass panel, fan count, shroud) rather than an invented tower.
 */
export function pcbPartRenderTraits() {
  try {
    const st = readState(STATE());
    const records = Array.isArray(st.records) ? st.records : [];
    const out = {};
    for (const r of records) {
      if (r.status === 'image-ref' && r.imageHint) out[norm(r.name)] = r.imageHint;
      if (r.imageHint && r.name) out[norm(r.name)] = r.imageHint;
    }
    return out;
  } catch {
    return {};
  }
}

export function pcbPartsIntelScoutContext() {
  try {
    const st = readState(STATE());
    const records = Array.isArray(st.records) ? st.records : [];
    if (!records.length) return '';
    const brand = records.filter((r) => r.status === 'brand-note').slice(0, 6);
    const avail = records.filter((r) => r.status === 'superseded' || r.status === 'restock').slice(0, 6);
    const lines = [`PARTS INTELLIGENCE — ${records.length} catalogue/brand/render fact(s) on file:`];
    if (brand.length) {
      lines.push('Brand price-perf / reliability notes:');
      for (const b of brand) lines.push(`  - ${b.name}: ${b.notes}${b.reliability !== 'verify' ? ` (${b.reliability})` : ''}`);
    }
    if (avail.length) {
      lines.push('Availability + supersession:');
      for (const a of avail) lines.push(`  - [${a.status}] ${a.name}${a.replacement ? ` → ${a.replacement}` : ''}: ${a.notes}`);
    }
    return `\n\n=== PARTS & PRODUCT KNOWLEDGE (AI Builder) ===\n${lines.join('\n')}`;
  } catch {
    return '';
  }
}

export const partsIntelScoutFile = STATE;