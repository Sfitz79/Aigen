/**
 * pcbGamerScout.js — AI Builder gamer-focused scout worker.
 *
 * Deep-dives individual game titles (and the most-played esports / AAA titles)
 * and records:
 *  - min / recommended system requirements (CPU, GPU, RAM, storage, VRAM),
 *  - which platform a title genuinely runs best on (PC vs console),
 *  - known issues + workarounds,
 *  - best in-game + OS/Windows settings for frame-rate and stability.
 *
 * The output feeds TWO products: the AI Builder FPS/requirements panels and
 * the PCTG System Optimizer's game-profile presets (Optimizer team consumes
 * .local/pcb-gamer-scout.json directly).
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  stateFile, readState, writeState, norm, id, cleanPriority, wrap,
  researchRound, mergeRecords, pushLog, writeMarkdown,
} from './pcbScoutCore.js';

const STATE = stateFile('pcb-gamer-scout.json');
const MD = () => path.join(process.cwd(), 'docs', 'pcb-gamer-scout.md');
const MAX_RECORDS = 150;

const QUERIES = [
  'most played Steam games system requirements 2026 optimization',
  'best settings FPS boost PC 2026 performance guides',
  'latest AAA PC release system requirements minimum recommended',
  'Windows 11 gaming optimization settings 2026 FPS',
  'esports titles best settings competitive FPS 2026',
  'PC game known issues workarounds latest patch performance',
];

const SYSTEM = `You are the PCTechGuy gamer scout — a PC gaming performance analyst who reports ACCURATE game requirements, platform comparisons and settings that the AI Builder (a PC configurator) and the PCTG System Optimizer app actually use.

Rules:
- Base everything on the supplied web search results. NEVER invent requirements, settings, frame rates or issues.
- Distinguish MINIMUM vs RECOMMENDED requirements precisely.
- "runsBestOn" must be PC, PC/console-equal, or console, with a reason.
- Settings must be concrete and saveable (e.g. "DLSS On / Quality, shadows High->Medium, cap FPS at 141").
- One record per game title. Keep notes UK-English and honest (no overclaiming).
- Output ONLY JSON: {"records":[{"title":"<game title>","genre":"shooter|rpg|battle-royale|sports|sim|strategy|moba|open-world|indie|other","min":{"cpu":"...","gpu":"...","ram":"...","storage":"...","vram":"..."},"recommended":{"cpu":"...","gpu":"...","ram":"...","storage":"...","vram":"..."},"runsBestOn":"pc|console|equal","platformReason":"<why>","knownIssues":["..."],"settings":["..."],"optimizerProfile":"<suggested PCTG Optimizer preset name, e.g. 'esports-max-fps' or 'quality-balanced'>","source":"<url>"}]} — up to 4 games.`;

function shapePrompt({ query, results }) {
  const block = results
    .map((r, i) => `${i + 1}. ${r.title}\nURL: ${r.url}\n${(r.snippet || '').slice(0, 300)}`)
    .join('\n\n')
    .slice(0, 9000);
  return `GAMER intelligence research for the AI Builder + PCTG Optimizer (query: "${query}").

SEARCH RESULTS:
${block || '(no results)'}

Output only the JSON records array as called for.`;
}

function cleanGame(rec, now) {
  const pick = (o, k) => wrap(o?.[k] ?? '', 140) || 'verify';
  return {
    id: id(`game:${norm(rec.title)}`),
    title: wrap(rec.title, 120),
    genre: wrap(rec.genre, 32) || 'other',
    min: { cpu: pick(rec.min, 'cpu'), gpu: pick(rec.min, 'gpu'), ram: pick(rec.min, 'ram'), storage: pick(rec.min, 'storage'), vram: pick(rec.min, 'vram') },
    recommended: { cpu: pick(rec.recommended, 'cpu'), gpu: pick(rec.recommended, 'gpu'), ram: pick(rec.recommended, 'ram'), storage: pick(rec.recommended, 'storage'), vram: pick(rec.recommended, 'vram') },
    runsBestOn: ['pc', 'console', 'equal'].includes(String(rec.runsBestOn || '').toLowerCase()) ? String(rec.runsBestOn).toLowerCase() : 'verify',
    platformReason: wrap(rec.platformReason, 200),
    knownIssues: Array.isArray(rec.knownIssues) ? rec.knownIssues.map((x) => wrap(x, 160)).slice(0, 5) : [],
    settings: Array.isArray(rec.settings) ? rec.settings.map((x) => wrap(x, 160)).slice(0, 8) : [],
    optimizerProfile: wrap(rec.optimizerProfile, 60),
    source: wrap(rec.source, 240),
    at: now,
    priority: cleanPriority(rec.priority),
  };
}

function render(r) {
  const req = (l, tag) =>
    `  - ${tag}: CPU ${l.cpu ?? 'verify'} · GPU ${l.gpu ?? 'verify'} · RAM ${l.ram ?? 'verify'} · Storage ${l.storage ?? 'verify'}${(l.vram && l.vram !== 'verify') ? ` · VRAM ${l.vram}` : ''}`;
  return (
    `### ${r.title} [${r.genre}] — runs best on: ${r.runsBestOn} (${r.platformReason || 'verify'})\n` +
    `MIN:\n${req(r.min, 'Min')}\n` +
    `REC:\n${req(r.recommended, 'Rec')}\n` +
    (r.settings.length ? `- Settings: ${r.settings.join('; ')}\n` : '') +
    (r.knownIssues.length ? `- Known issues: ${r.knownIssues.join('; ')}\n` : '') +
    (r.optimizerProfile ? `- Optimizer profile: ${r.optimizerProfile}\n` : '') +
    (r.source ? `- Source: ${r.source}\n` : '')
  );
}

export async function runPcbGamerScout() {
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
  const games = raw.map((r) => cleanGame(r, now)).filter((r) => r.title);
  const { fresh, merged } = mergeRecords(st, 'records', games, { max: MAX_RECORDS, keyFn: (r) => r.title });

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
    title: 'PCTG AI Builder + Optimizer — Gamer Scout (requirements · platforms · settings)',
    sectionHead: 'Game Intel on File',
    renderRecord: render,
  });

  return {
    status: fresh.length ? 'ok' : 'done',
    query,
    generated: fresh.length,
    total: merged.length,
    note: fresh.length
      ? `Gamer scout: "${query}" → ${fresh.length} new game profile(s) (${merged.length} on file).`
      : `Gamer scout: "${query}" → no new profiles (${merged.length} on file).`,
  };
}

export function readPcbGamerScout() {
  return readState(STATE());
}

export function pcbGamerScoutContext() {
  try {
    const st = readState(STATE());
    const games = Array.isArray(st.records) ? st.records : [];
    if (!games.length) return '';
    const lines = [
      `GAMER INTELLIGENCE — ${games.length} title profile(s) on file (requirements, best-platform, settings):`,
    ];
    for (const g of games.slice(0, 8)) {
      const rec = g.recommended || {};
      lines.push(
        `- ${g.title} [${g.genre}]: runs best on ${g.runsBestOn}${g.platformReason ? ` (${g.platformReason})` : ''}; rec = CPU ${rec.cpu || 'verify'} / GPU ${rec.gpu || 'verify'} / RAM ${rec.ram || 'verify'} / ${rec.vram ? `VRAM ${rec.vram}; ` : ''}${g.settings?.length ? `settings: ${g.settings.slice(0, 2).join('; ')}` : ''}${g.optimizerProfile ? `; optimizer: ${g.optimizerProfile}` : ''}`
      );
    }
    return `\n\n=== GAME REQUIREMENTS & OPTIMISATION INTELLIGENCE (AI Builder + Optimizer) ===\n${lines.join('\n')}`;
  } catch {
    return '';
  }
}

export const gamerScoutFile = STATE;