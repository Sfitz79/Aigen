/**
 * pcbScoutCore.js — shared plumbing for the AI Builder scout workers.
 *
 * Four scouts (hardware, games, competitor, parts-intel) each own a state file
 * under .local/, a human-readable markdown brief under docs/, and a context
 * function injected into the Genie system prompt. This module gives them a
 * single, consistent set of helpers (read/write state, id + dedupe utilities,
 * LLM JSON extraction, markdown writers, log rolling) so the workforce can run
 * any of them without duplicating scaffolding.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { generateText, extractJson } from './llm.js';
import { webSearch } from './webIntel.js';
import { dataFile } from './config.js';

// dataFile() = <cwd>/.local locally, /tmp/aigen-local on Vercel. .local is in
// .vercelignore, so the old hardcoded path never existed in production at all.
export function stateFile(name) {
  return () => dataFile(name);
}

export function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

export function writeState(file, st) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(st, null, 2), 'utf8');
  } catch {}
}

export function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function id(key) {
  return crypto.createHash('sha1').update(String(key || '')).digest('hex').slice(0, 10);
}

export function cleanPriority(v) {
  const p = String(v || 'medium').toLowerCase();
  return p === 'high' || p === 'medium' || p === 'low' ? p : 'medium';
}

export function cleanEffort(v) {
  const e = String(v || 'M').toUpperCase();
  return e === 'S' || e === 'M' || e === 'L' ? e : 'M';
}

export function cleanGbp(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function wrap(text, max) {
  return String(text || '').trim().slice(0, max || 400);
}

/**
 * Ask the active LLM for a JSON payload grounded ONLY in the supplied web
 * results. Any failure returns null so the caller can log + skip gracefully.
 */
export async function askScout({ system, prompt, maxTokens = 2000, temperature = 0.4 }) {
  try {
    const raw = String(await generateText({ system, prompt, json: true, temperature, maxTokens }));
    const parsed = extractJson(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Run a web search + LLM distillation round-robin over the scout's query
 * rotation (with occasional re-queries of the freshest topics). Returns the
 * raw parsed payload or null when nothing usable came back.
 */
export async function researchRound({ queries, system, shapePrompt, queryFor, runCount }) {
  const query = queryFor || queries[runCount % queries.length];
  let results = [];
  try {
    results = await webSearch(query, { maxResults: 8 });
  } catch {
    results = [];
  }
  const prompt = shapePrompt({ query, results });
  const parsed = await askScout({ system, prompt });
  if (!parsed) return { query, results, payload: null };
  return { query, results, payload: parsed };
}

/**
 * Merge freshly found records under `kind` into an existing state array,
 * deduped by title/slug and capped at max. Returns { fresh, merged }.
 */
export function mergeRecords(st, kind, records, { max = 150, keyFn = (r) => r.title || r.name || r.id } = {}) {
  const seen = new Set((st[kind] || []).map((r) => norm(keyFn(r))));
  const fresh = [];
  for (const r of records || []) {
    const n = norm(keyFn(r));
    if (!n || seen.has(n)) continue;
    seen.add(n);
    fresh.push(r);
  }
  const merged = [...fresh, ...(st[kind] || [])].slice(0, max);
  return { fresh, merged };
}

export function pushLog(st, entry, max = 24) {
  const now = new Date().toISOString();
  st.log = [{ at: now, ...entry }, ...(st.log || [])].slice(0, max);
}

export function writeMarkdown(stateFile, st, { title, sectionHead, renderRecord }) {
  try {
    const toPath = typeof stateFile === 'function' ? stateFile() : stateFile;
    const at = new Date(st.updatedAt || Date.now()).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });
    const records = st.records || [];
    const lines = [
      `# ${title}`,
      `Updated: ${at} · Run #${st.runCount || 0} · ${records.length} record(s) on file (see ${toPath} for full state)`,
      '',
    ];
    if (st.lastQuery) lines.push(`Latest research: "${st.lastQuery}"`, '');
    if (records.length) {
      lines.push(`## ${sectionHead}`);
      for (const r of records.slice(0, 25)) lines.push(renderRecord(r), '');
    } else {
      lines.push('_No records yet — the scout runs on the workforce schedule._');
    }
    fs.mkdirSync(path.dirname(toPath), { recursive: true });
    fs.writeFileSync(toPath, lines.join('\n'));
  } catch {}
}