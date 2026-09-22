/**
 * pcbCompetitorScout.js — AI Builder competitor scout worker.
 *
 * Monitors direct competitors of the AI Builder (pctechguy.app):
 *  - online configurators / build tools (PC Specialist, CyberPower, Scan 3XS,
 *    Overclockers configurators, Chillblast, etc.),
 *  - builder pricing + fee models, delivery/lead times, warranty, financing,
 *  - services and "why buy from them" angles we must match or beat.
 *
 * Output is stored as competitor profiles plus "why we differ" batched notes so
 * the Genie and app team can keep pctechguy.app differentiated and borrow
 * genuinely good ideas without copy-paste.
 *
 * Records:
 *   { id, name, url, type: 'builder'|'retailer'|'service',
 *     configTool, pricing, feeModel, warranty, delivery, finance,
 *     strengths, weaknesses, ideas, whyWeDiffer, at }
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  stateFile, readState, writeState, norm, id, cleanPriority, wrap,
  researchRound, mergeRecords, pushLog, writeMarkdown,
} from './pcbScoutCore.js';

const STATE = stateFile('pcb-competitor-scout.json');
const MD = () => path.join(process.cwd(), 'docs', 'pcb-competitor-scout.md');
const MAX_RECORDS = 60;

const QUERIES = [
  'UK custom PC builder configurator pricing warranty delivery 2026',
  'PC Specialist vs CyberPower PC custom build prices fees 2026',
  'Scan 3XS custom PC configurator options warranty review',
  'UK gaming PC builder free build rigging testing delivery time 2026',
  'custom PC financing UK builder monthly payments 2026',
  'prebuilt gaming PC builder services UK what is included',
];

const SYSTEM = `You are the PCTechGuy competitor scout — a competitive analyst for a UK custom PC builder (pctechguy.app) who tracks rival configurators, pricing models, warranties and services so we can stay differentiated.

Rules:
- Base everything on the supplied web search results. NEVER invent competitor prices, fees, warranties or features.
- UK English, GBP. Focus on UK builders: PC Specialist, CyberPower PC, Scan 3XS, Overclockers, Chillblast, AWD-IT, ALIENWARE/Komplett if present.
- For every competitor, note at least one genuine "why we differ" point and one idea we could legitimately borrow (never copy branding).
- One record per competitor brand.
- Output ONLY JSON: {"records":[{"name":"<brand>","url":"<url>","type":"builder|retailer|service","configTool":"<what their configurator does>","feeModel":"<build fee / margin approach as evidenced>","warranty":"<evidenced warranty>","delivery":"<evidenced lead time/delivery>","finance":"<evidenced financing>","strengths":["..."],"weaknesses":["..."],"ideas":["<borrowable idea>"],"whyWeDiffer":"<how pctechguy.app beats this>","source":"<url>"}]} — up to 4 competitors.`;

function shapePrompt({ query, results }) {
  const block = results
    .map((r, i) => `${i + 1}. ${r.title}\nURL: ${r.url}\n${(r.snippet || '').slice(0, 300)}`)
    .join('\n\n')
    .slice(0, 9000);
  return `COMPETITOR research for the AI Builder (query: "${query}").

SEARCH RESULTS:
${block || '(no results)'}

Output only the JSON records array as called for.`;
}

function blind(rec, now) {
  const arr = (v) => (Array.isArray(v) ? v.map((x) => wrap(x, 160)).filter(Boolean).slice(0, 5) : []);
  return {
    id: id(`comp:${norm(rec.name)}`),
    name: wrap(rec.name, 80),
    url: wrap(rec.url, 240),
    type: ['builder', 'retailer', 'service'].includes(String(rec.type || '').toLowerCase()) ? String(rec.type).toLowerCase() : 'builder',
    configTool: wrap(rec.configTool, 220),
    feeModel: wrap(rec.feeModel, 200),
    warranty: wrap(rec.warranty, 140),
    delivery: wrap(rec.delivery, 140),
    finance: wrap(rec.finance, 140),
    strengths: arr(rec.strengths),
    weaknesses: arr(rec.weaknesses),
    ideas: arr(rec.ideas),
    whyWeDiffer: wrap(rec.whyWeDiffer, 240),
    source: wrap(rec.source, 240),
    at: now,
    priority: cleanPriority(rec.priority),
  };
}

function render(r) {
  const line = (k, v) => (v && v !== 'verify' && v !== '' ? `- ${k}: ${v}\n` : '');
  return (
    `### ${r.name} [${r.type}]${r.url ? ` — ${r.url}` : ''}\n` +
    line('Configurator', r.configTool) +
    line('Fee model', r.feeModel) +
    line('Warranty', r.warranty) +
    line('Delivery', r.delivery) +
    line('Finance', r.finance) +
    (r.strengths.length ? `- Strengths: ${r.strengths.join('; ')}\n` : '') +
    (r.weaknesses.length ? `- Weaknesses: ${r.weaknesses.join('; ')}\n` : '') +
    (r.ideas.length ? `- Borrowable ideas: ${r.ideas.join('; ')}\n` : '') +
    (r.whyWeDiffer ? `- Why we differ: ${r.whyWeDiffer}\n` : '') +
    (r.source ? `- Source: ${r.source}\n` : '')
  );
}

export async function runPcbCompetitorScout() {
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
  const comps = raw.map((r) => blind(r, now)).filter((r) => r.name);
  const { fresh, merged } = mergeRecords(st, 'records', comps, { max: MAX_RECORDS, keyFn: (r) => r.name });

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
    title: 'PCTG AI Builder — Competitor Scout (builders · pricing · services)',
    sectionHead: 'Competitor Profiles',
    renderRecord: render,
  });

  return {
    status: fresh.length ? 'ok' : 'done',
    query,
    generated: fresh.length,
    total: merged.length,
    note: fresh.length
      ? `Competitor scout: "${query}" → ${fresh.length} new competitor profile(s) (${merged.length} on file).`
      : `Competitor scout: "${query}" → no new profiles (${merged.length} on file).`,
  };
}

export function readPcbCompetitorScout() {
  return readState(STATE());
}

export function pcbCompetitorScoutContext() {
  try {
    const st = readState(STATE());
    const comps = Array.isArray(st.records) ? st.records : [];
    if (!comps.length) return '';
    const lines = [`COMPETITOR INTELLIGENCE — ${comps.length} UK builder/retailer profile(s) on file:`];
    for (const c of comps.slice(0, 6)) {
      lines.push(
        `- ${c.name}: ${c.feeModel || c.configTool || 'see file'}${c.warranty ? ` · warranty ${c.warranty}` : ''}${c.delivery ? ` · ${c.delivery}` : ''}${c.whyWeDiffer ? ` — differ: ${c.whyWeDiffer}` : ''}`
      );
      if (c.ideas?.length) lines.push(`  ⌁ borrowable: ${c.ideas.join('; ')}`);
    }
    return `\n\n=== COMPETITOR INTELLIGENCE (AI Builder) ===\n${lines.join('\n')}`;
  } catch {
    return '';
  }
}

export const competitorScoutFile = STATE;