/**
 * pcbHardwareScout.js — AI Builder hardware scout worker.
 *
 * Researches the CURRENT UK component market for the AI Builder (pctechguy.app):
 *  - street prices for the most popular parts (vs SCAN/OCUK/Amazon UK),
 *  - best price-to-performance picks per budget tier and resolution,
 *  - factual compatibility/spec facts (socket, chipset, memory standard, PSU),
 *  - reliability / review notes for the parts we carry.
 *
 * Each run covers one query from a rotation; findings are merged into a stable
 * state file (.local/pcb-hardware-scout.json) so the Genie + app team can pull
 * verified, current facts without re-fetching.
 *
 * Output records:
 *   { id, title, type: 'price'|'value'|'spec'|'review', part, category,
 *     price, url, source, religion: '<reliability note>', notes, at }
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  stateFile, readState, writeState, norm, id, cleanPriority, wrap,
  researchRound, mergeRecords, pushLog, writeMarkdown,
} from './pcbScoutCore.js';

const STATE = stateFile('pcb-hardware-scout.json');
const MD = () => path.join(process.cwd(), 'docs', 'pcb-hardware-scout.md');
const MAX_RECORDS = 200;

const QUERIES = [
  'best value GPU deals UK current prices RTX RX 2026',
  'best price to performance CPU UK gaming 2026 AMD Intel',
  'gaming PC build best value parts UK £800 £1200 2026',
  'PSU reliability rankings 2026 UK which PSU brand',
  'RAM DDR5 best price 6000MHz CL30 UK 2026',
  'NVMe SSD best price to performance UK 2026 1TB',
  'LGA1851 vs AM5 motherboard best value 2026',
  'UK component street prices graphics card deals this week',
];

const SYSTEM = `You are the PCTechGuy hardware scout — a UK PC component market researcher who reports CURRENT, VERIFIED component pricing, value picks and compatibility facts.

Rules:
- Base EVERY fact on the supplied web search results. NEVER invent prices, specs, part numbers, URLs or retailers.
- UK English. Prices are GBP (£). Prefer SCAN, Overclockers UK, Amazon UK, Currys, AWD-IT sources when present in the results.
- One fact per record. Every record must be something a PC configurator can actually USE (a real street price, a verified value pick, a compatibility fact, or a reliability note).
- Output ONLY JSON: {"records":[{"title":"<fact headline>","type":"price|value|spec|review","part":"<real part/class, e.g. RTX 5070 or DDR5 6000 CL30>","category":"gpu|cpu|motherboard|ram|storage|psu|case|cooler","price":"<GBP number if a real price, else omit>","url":"<source url>","reliability":"<reliability note or 'verify' if none>","notes":"<1-2 sentence, actionable>"}]} — up to 6 records. Skip anything speculative.`;

function shapePrompt({ query, results }) {
  const block = results
    .map((r, i) => `${i + 1}. ${r.title}\nURL: ${r.url}\n${(r.snippet || '').slice(0, 300)}`)
    .join('\n\n')
    .slice(0, 9000);
  return `AI Builder HARDWARE market research (query: "${query}").

SEARCH RESULTS:
${block || '(no results)'}

Output only the JSON records array as called for.`;
}

function blind(rec, now) {
  return {
    id: id(`${rec.type}:${norm(rec.title)}`),
    title: wrap(rec.title, 160),
    type: ['price', 'value', 'spec', 'review'].includes(String(rec.type || '').toLowerCase())
      ? String(rec.type).toLowerCase()
      : 'spec',
    part: wrap(rec.part, 120),
    category: wrap(rec.category, 40) || 'component',
    price: Number(rec.price) > 0 ? Number(rec.price) : null,
    url: wrap(rec.url, 240),
    source: rec.source || '',
    reliability: wrap(rec.reliability, 200) || 'verify',
    notes: wrap(rec.notes, 260),
    at: now,
    priority: cleanPriority(rec.priority),
  };
}

function render(r) {
  const price = r.price ? ` — £${Number(r.price).toLocaleString('en-GB')}` : '';
  return (
    `### [${String(r.type).toUpperCase()}] ${r.title}${price}\n` +
    `- Part: ${r.part} · Category: ${r.category}\n` +
    (r.notes ? `- Notes: ${r.notes}\n` : '') +
    (r.reliability && r.reliability !== 'verify' ? `- Reliability: ${r.reliability}\n` : '') +
    (r.url ? `- Source: ${r.url}\n` : '')
  );
}

export async function runPcbHardwareScout() {
  const st = readState(STATE());
  const runCount = Number(st.runCount || 0);
  const { query, results, payload } = await researchRound({
    queries: QUERIES,
    system: SYSTEM,
    shapePrompt,
    runCount,
  });

  const now = new Date().toISOString();
  const raw = Array.isArray(payload?.records) ? payload.records : [];
  const records = raw.map((r) => blind(r, now)).filter((r) => r.title);
  const { fresh, merged } = mergeRecords(st, 'records', records, { max: MAX_RECORDS, keyFn: (r) => r.title });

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
    title: 'PCTG AI Builder — Hardware Scout (prices · value · compatibility · reliability)',
    sectionHead: 'Hardware Intel on File',
    renderRecord: render,
  });

  return {
    status: fresh.length ? 'ok' : 'done',
    query,
    generated: fresh.length,
    total: merged.length,
    note: fresh.length
      ? `Hardware scout: "${query}" → ${fresh.length} new fact(s) (${merged.length} on file).`
      : `Hardware scout: "${query}" → no new facts (${merged.length} on file).`,
  };
}

export function readPcbHardwareScout() {
  return readState(STATE());
}

export function pcbHardwareScoutContext() {
  try {
    const st = readState(STATE());
    const records = Array.isArray(st.records) ? st.records : [];
    if (!records.length) return '';
    const worth = records.filter((r) => r.type !== 'spec').slice(0, 6);
    const specs = records.filter((r) => r.type === 'spec').slice(0, 3);
    const lines = [
      `AI BUILDERS HARDWARE SCOUT — ${records.length} verified UK market fact(s) on file (last pull: ${st.lastQuery || '—'}):`,
    ];
    for (const r of worth) {
      lines.push(`- [${r.type}] ${r.part} — ${r.title}${r.price ? ` @ £${r.price.toLocaleString('en-GB')}` : ''}${r.url ? ` (${r.url})` : ''}`);
    }
    if (specs.length) {
      lines.push('Verified spec/compatibility facts:');
      for (const s of specs) lines.push(`  - ${s.part}: ${s.notes}`);
    }
    return `\n\n=== HARDWARE MARKET INTELLIGENCE (AI Builder) ===\n${lines.join('\n')}`;
  } catch {
    return '';
  }
}

export const hardwareScoutFile = STATE;