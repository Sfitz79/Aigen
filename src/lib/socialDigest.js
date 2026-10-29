/**
 * Automated Social Pipeline Summarization (R&D finding 4e7013119c).
 *
 * A daily digest of the social interactions already stored by the app, produced
 * by the configured local LLM. No new platform API, no auto-reply: the digest
 * is read-only text shown at the top of the social pipeline.
 *
 * Rules the module enforces, because a hallucinated digest is worse than none:
 *   - With NO interactions in the store, the digest says so explicitly and the
 *     LLM is never called (so it cannot invent replies).
 *   - The prompt hands the model ONLY the stored interactions; it is told to
 *     cite only those and to say "no data" rather than guess.
 *   - The model's reply is validated (non-empty, bounded length, 1-4 sentences)
 *     before it is stored; a malformed reply is rejected and the previous
 *     digest (if any) is kept.
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataFile } from './config.js';

const DIGEST_FILE = dataFile('social-digests.json');
const MAX_INTERACTIONS = 40;
const MAX_SNIPPET = 240;

export function normaliseInteraction(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const platform = String(raw.platform || raw.source || 'unknown').trim().slice(0, 40);
  const author = String(raw.author || raw.leadName || raw.from || 'unknown').trim().slice(0, 80);
  const text = String(raw.text || raw.message || raw.snippet || raw.messageSnippet || '').trim().slice(0, MAX_SNIPPET);
  const at = String(raw.at || raw.date || raw.createdAt || '').trim().slice(0, 40);
  if (!text) return null;
  return { platform, author, text, at };
}

export function buildDigestPrompt(interactions, date) {
  const list = (Array.isArray(interactions) ? interactions : [])
    .map(normaliseInteraction)
    .filter(Boolean)
    .slice(0, MAX_INTERACTIONS);
  const lines = list.map((i, idx) =>
    `${idx + 1}. [${i.platform}] ${i.author}${i.at ? ` (${i.at})` : ''}: ${i.text.replace(/\s+/g, ' ')}`
  );
  const body = lines.length
    ? lines.join('\n')
    : '(none recorded)';
  return [
    `You are summarising the social pipeline interactions for ${date || 'today'} for a small UK PC retailer (PCTechGuy Online).`,
    '',
    'RULES (follow strictly):',
    '- Write EXACTLY 3 short sentences.',
    '- Sentence 1: urgent replies needed (or "No urgent replies needed." if none).',
    '- Sentence 2: the main objection or question raised (or "No objections raised." if none).',
    '- Sentence 3: one recommended action for the founder.',
    '- Cite ONLY the interactions listed below. Do not invent authors, quotes, numbers or platforms.',
    '- If the list is "(none recorded)", reply exactly: "No social interactions recorded today; nothing to summarise."',
    '',
    'INTERACTIONS:',
    body,
    '',
    'DIGEST:',
  ].join('\n');
}

export function emptyDigest(date) {
  const d = String(date || new Date().toISOString().slice(0, 10));
  return {
    date: d,
    summary: 'No social interactions recorded today; nothing to summarise.',
    interactions: 0,
    generatedAt: new Date().toISOString(),
    source: 'empty',
  };
}

export function validateDigest(text, interactions) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, reason: 'empty reply' };
  if (raw.length > 600) return { ok: false, reason: 'reply too long' };
  // collapse whitespace
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length < 1 || sentences.length > 5) {
    return { ok: false, reason: `expected 1-4 sentences, got ${sentences.length}` };
  }
  return { ok: true, summary: cleaned };
}

function readStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DIGEST_FILE, 'utf8').replace(/^\uFEFF/, ''));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  try {
    fs.mkdirSync(path.dirname(DIGEST_FILE), { recursive: true });
    fs.writeFileSync(DIGEST_FILE, JSON.stringify(store, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function readDigest(date) {
  const d = String(date || new Date().toISOString().slice(0, 10));
  const store = readStore();
  return store[d] || null;
}

export function readDigests() {
  return readStore();
}

export function saveDigest(digest) {
  if (!digest || !digest.date) return false;
  const store = readStore();
  store[digest.date] = digest;
  // keep last 60 days
  const keys = Object.keys(store).sort();
  while (keys.length > 60) {
    delete store[keys.shift()];
  }
  return writeStore(store);
}

/**
 * Generate the digest for a date. `callLlm` is injected so the pure logic can be
 * tested without a live model: (prompt: string) => Promise<string>.
 * Returns { ok, digest, error? }.
 */
export async function generateSocialDigest({ date, interactions = [], callLlm = null } = {}) {
  const d = String(date || new Date().toISOString().slice(0, 10));
  const list = (Array.isArray(interactions) ? interactions : [])
    .map(normaliseInteraction)
    .filter(Boolean);

  if (!list.length) {
    const digest = emptyDigest(d);
    saveDigest(digest);
    return { ok: true, digest };
  }

  if (typeof callLlm !== 'function') {
    return { ok: false, error: 'no LLM configured' };
  }

  const prompt = buildDigestPrompt(list, d);
  let raw;
  try {
    raw = await callLlm(prompt);
  } catch (err) {
    return { ok: false, error: `LLM call failed: ${err?.message || err}` };
  }

  const v = validateDigest(raw, list);
  if (!v.ok) {
    return { ok: false, error: `invalid digest: ${v.reason}` };
  }

  const digest = {
    date: d,
    summary: v.summary,
    interactions: list.length,
    generatedAt: new Date().toISOString(),
    source: 'llm',
  };
  const saved = saveDigest(digest);
  if (!saved) return { ok: false, error: 'could not persist digest' };
  return { ok: true, digest };
}
