/**
 * Automated Insight Generation (Text-to-Action) (R&D finding cbdccd4110).
 *
 * A daily text summary of conversion drivers from the leads already captured by
 * the app (Facebook group sweep + CRM pipeline), produced by the configured
 * local LLM. Read-only: the digest never sends a message or changes a lead.
 *
 * Rules the module enforces, because a hallucinated insight is worse than none:
 *   - With NO leads in the store, the insight says so explicitly and the LLM is
 *     never called (so it cannot invent leads).
 *   - The prompt hands the model ONLY the stored leads; it is told to cite only
 *     those and to say "no data" rather than guess.
 *   - The model's reply is validated (non-empty, bounded length, 1-5 sentences)
 *     before it is stored; a malformed reply is rejected and the previous
 *     insight (if any) is kept.
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataFile } from './config.js';
import { readParsedLeads } from './leads.js';

const INSIGHT_FILE = dataFile('lead-insights.json');
const MAX_LEADS = 40;
const MAX_SNIPPET = 240;

export function normaliseLead(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.leadName || raw.name || raw.lead_name || '').trim().slice(0, 80);
  const status = String(raw.status || 'new').trim().slice(0, 30);
  const score = raw.score != null && raw.score !== '' ? Number(raw.score) : null;
  const budget = raw.budget != null && raw.budget !== '' ? Number(raw.budget) : null;
  const platform = String(raw.platform || raw.source || 'unknown').trim().slice(0, 40);
  const group = String(raw.groupName || raw.group_name || '').trim().slice(0, 80);
  const message = String(raw.messageSnippet || raw.message_snippet || raw.notes || raw.message || '').trim().slice(0, MAX_SNIPPET);
  const date = String(raw.date || raw.createdAt || raw.updatedAt || '').trim().slice(0, 40);
  if (!name && !group && !message) return null;
  return { name: name || 'unknown', status, score, budget, platform, group, message, date };
}

export function buildInsightPrompt(leads, date) {
  const list = (Array.isArray(leads) ? leads : [])
    .map(normaliseLead)
    .filter(Boolean)
    .slice(0, MAX_LEADS);
  const lines = list.map((l, idx) => {
    const parts = [];
    parts.push((idx + 1) + '. ' + l.name);
    if (l.status) parts.push('status=' + l.status);
    if (l.score != null && !Number.isNaN(l.score)) parts.push('score=' + l.score);
    if (l.budget != null && !Number.isNaN(l.budget)) parts.push('budget=£' + l.budget);
    if (l.platform) parts.push('platform=' + l.platform);
    if (l.group) parts.push('group=' + l.group);
    if (l.date) parts.push('date=' + l.date);
    if (l.message) parts.push('msg="' + l.message.replace(/\s+/g, ' ') + '"');
    return parts.join(' | ');
  });
  const body = lines.length ? lines.join('\n') : '(none captured)';
  return [
    'You are analysing the captured leads for ' + (date || 'today') + ' for a small UK PC retailer (PCTechGuy Online).',
    '',
    'RULES (follow strictly):',
    '- Write EXACTLY 3 short sentences.',
    '- Sentence 1: the hottest leads and why they qualify (or "No hot leads." if none).',
    '- Sentence 2: the main objection or question raised (or "No objections raised." if none).',
    '- Sentence 3: one recommended action for the founder.',
    '- Cite ONLY the leads listed below. Do not invent names, quotes, numbers, budgets or platforms.',
    '- If the list is "(none captured)", reply exactly: "No leads captured yet; nothing to analyse."',
    '',
    'LEADS:',
    body,
    '',
    'INSIGHT:',
  ].join('\n');
}

export function emptyInsight(date) {
  const d = String(date || new Date().toISOString().slice(0, 10));
  return {
    date: d,
    summary: 'No leads captured yet; nothing to analyse.',
    leads: 0,
    generatedAt: new Date().toISOString(),
    source: 'empty',
  };
}

export function validateInsight(text, leads) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, reason: 'empty reply' };
  if (raw.length > 600) return { ok: false, reason: 'reply too long' };
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length < 1 || sentences.length > 5) {
    return { ok: false, reason: 'expected 1-5 sentences, got ' + sentences.length };
  }
  return { ok: true, summary: cleaned };
}

function readStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(INSIGHT_FILE, 'utf8').replace(/^\uFEFF/, ''));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  try {
    fs.mkdirSync(path.dirname(INSIGHT_FILE), { recursive: true });
    fs.writeFileSync(INSIGHT_FILE, JSON.stringify(store, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function readInsight(date) {
  const d = String(date || new Date().toISOString().slice(0, 10));
  const store = readStore();
  return store[d] || null;
}

export function readInsights() {
  return readStore();
}

export function saveInsight(insight) {
  if (!insight || !insight.date) return false;
  const store = readStore();
  store[insight.date] = insight;
  const keys = Object.keys(store).sort();
  while (keys.length > 60) {
    delete store[keys.shift()];
  }
  return writeStore(store);
}

export async function generateLeadInsight({ date, leads = null, callLlm = null } = {}) {
  const d = String(date || new Date().toISOString().slice(0, 10));
  let list = Array.isArray(leads) ? leads : null;
  if (list === null) {
    try {
      list = readParsedLeads();
    } catch {
      list = [];
    }
  }
  const normalised = (Array.isArray(list) ? list : [])
    .map(normaliseLead)
    .filter(Boolean);

  if (!normalised.length) {
    const insight = emptyInsight(d);
    saveInsight(insight);
    return { ok: true, insight };
  }

  if (typeof callLlm !== 'function') {
    return { ok: false, error: 'no LLM configured' };
  }

  const prompt = buildInsightPrompt(normalised, d);
  let raw;
  try {
    raw = await callLlm(prompt);
  } catch (err) {
    return { ok: false, error: 'LLM call failed: ' + (err && err.message ? err.message : err) };
  }

  const v = validateInsight(raw, normalised);
  if (!v.ok) {
    return { ok: false, error: 'invalid insight: ' + v.reason };
  }

  const insight = {
    date: d,
    summary: v.summary,
    leads: normalised.length,
    generatedAt: new Date().toISOString(),
    source: 'llm',
  };
  const saved = saveInsight(insight);
  if (!saved) return { ok: false, error: 'could not persist insight' };
  return { ok: true, insight };
}
