import fs from 'node:fs';
import path from 'node:path';
import { generateText, extractJson, llmProviderInfo } from './llm.js';
import { CONFIG } from './config.js';
import { readRuntimeJson, writeRuntimeJson } from './runtimeStore.js';

// Logical bundle-relative path, resolved through runtimeStore. This file is BOTH
// a public asset (served at /content/model-intel.json) and runtime-updated
// state, and that combination is why it went wrong: it was written straight to
// public/content/, which is inside the read-only deployment bundle on Vercel.
//
// Measured on production 2026-10-01: POST /api/knowledge/models returned
// HTTP 500 `EROFS: read-only file system, open
// '/var/task/public/content/model-intel.json'` after burning 28 seconds. The
// GET worked, because reading the bundled seed is allowed - only the write
// failed, which is why this looked like a working feature.
//
// runtimeStore keeps local behaviour byte-identical (writePath returns the
// original bundle path off Vercel, so public/ assets and every existing script
// are untouched) and only redirects the WRITE to a writable dir on Vercel,
// preferring that value on later reads in the same instance.
const MODEL_INTEL_PARTS = ['public', 'content', 'model-intel.json'];

/* Online sources the Genie uses to keep its model/LLM knowledgebase current.
   Plain public pages (no auth). fetch is best-effort: any source that fails is
   recorded and the last good data is kept. */
export const MODEL_INTEL_SOURCES = [
  { name: 'Google Gemini models', url: 'https://ai.google.dev/gemini-api/docs/models' },
  { name: 'Anthropic Claude models', url: 'https://docs.anthropic.com/en/docs/about-claude/models/overview' },
  { name: 'OpenAI models', url: 'https://platform.openai.com/docs/models' },
  { name: 'Mistral models', url: 'https://docs.mistral.ai/getting-started/models/models_overview/' },
  { name: 'DeepSeek docs', url: 'https://api-docs.deepseek.com/' },
  { name: 'Ollama library (Llama)', url: 'https://ollama.com/library/llama4' },
];

const SEED_MODELS = [
  {
    id: 'gpt-5.1',
    provider: 'openai',
    org: 'OpenAI',
    context: 400000,
    modalities: ['text', 'image-in', 'image-out', 'audio-in'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'web-search', 'vision', 'code', 'structured-output', 'multilingual'],
    bestFor: 'All-round flagship: marketing strategy, copy, analysis, image understanding + generation, research.',
    notes: '2026 flagship GPT; strong instruction following + integrated code/image. Good default cloud pick for this app.',
    tier: 'frontier',
  },
  {
    id: 'gpt-5',
    provider: 'openai',
    org: 'OpenAI',
    context: 400000,
    modalities: ['text', 'image-in', 'image-out', 'audio-in'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'web-search', 'vision', 'code', 'multilingual'],
    bestFor: 'General copy, analysis and agent workflows.',
    notes: 'Previous flagship; still capable, cheaper than 5.1.',
    tier: 'frontier',
  },
  {
    id: 'gpt-4o',
    provider: 'openai',
    org: 'OpenAI',
    context: 128000,
    modalities: ['text', 'image-in', 'audio-in'],
    abilities: ['vision', 'tool-use', 'multilingual', 'code'],
    bestFor: 'Fast everyday copy + captions on older setups.',
    notes: 'Legacy fast omnimodel.',
    tier: 'mainstream',
  },
  {
    id: 'claude-opus-4.5',
    provider: 'anthropic',
    org: 'Anthropic',
    context: 200000,
    modalities: ['text', 'image-in'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'code', 'web-search', 'structured-output', 'multilingual'],
    bestFor: 'Premium reasoning + writing: long-form strategy, ad scripts, complex plans.',
    notes: 'Strong balance of writing quality and agentic coding.',
    tier: 'frontier',
  },
  {
    id: 'claude-sonnet-4.5',
    provider: 'anthropic',
    org: 'Anthropic',
    context: 200000,
    modalities: ['text', 'image-in'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'code', 'web-search', 'structured-output'],
    bestFor: 'Fast-high-quality mix: everyday strategy, code edits, structured generation.',
    notes: 'Most-used Anthropic tier.',
    tier: 'frontier',
  },
  {
    id: 'claude-haiku-4.5',
    provider: 'anthropic',
    org: 'Anthropic',
    context: 200000,
    modalities: ['text', 'image-in'],
    abilities: ['reasoning', 'tool-use', 'code', 'structured-output'],
    bestFor: 'Cheap, fast bulk tasks (hashtags, alt text, batch captions).',
    notes: 'Budget tier.',
    tier: 'streaming',
  },
  {
    id: 'gemini-3.6-flash',
    provider: 'google',
    org: 'Google',
    context: 1000000,
    modalities: ['text', 'image-in', 'image-out', 'audio-in', 'audio-out', 'video-in'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'web-search', 'vision', 'code', 'multilingual', 'structured-output', 'long-context'],
    bestFor: 'This app\'s configured default LLM: huge context, multimodal, free-tier friendly.',
    notes: 'Set as GEMINI_MODEL default in aigen-studio.',
    tier: 'frontier',
  },
  {
    id: 'gemini-3.5-pro',
    provider: 'google',
    org: 'Google',
    context: 1000000,
    modalities: ['text', 'image-in', 'image-out', 'audio-in', 'video-in'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'web-search', 'vision', 'code', 'long-context', 'multilingual'],
    bestFor: 'Deep research + long-strategy work needing big context windows.',
    notes: 'Pro-tier Gemini for 2026.',
    tier: 'frontier',
  },
  {
    id: 'gemini-2.5-pro',
    provider: 'google',
    org: 'Google',
    context: 1000000,
    modalities: ['text', 'image-in', 'audio-in', 'video-in'],
    abilities: ['reasoning', 'tool-use', 'web-search', 'vision', 'code', 'long-context'],
    bestFor: 'Compatibility fallback for older Gemini keys.',
    notes: 'Previous flagship.',
    tier: 'mainstream',
  },
  {
    id: 'llama-4-scout',
    provider: 'meta',
    org: 'Meta',
    context: 10000000,
    modalities: ['text'],
    abilities: ['reasoning', 'long-context', 'code', 'multilingual'],
    bestFor: 'Huge-context local/self-hosted option via Ollama.',
    notes: 'MoE model, ~105B with 17B active; runs locally on strong hardware.',
    tier: 'local',
  },
  {
    id: 'llama-3.3-70b',
    provider: 'meta',
    org: 'Meta',
    context: 128000,
    modalities: ['text'],
    abilities: ['reasoning', 'code', 'multilingual'],
    bestFor: 'Strong local all-rounder for marketing copy.',
    notes: 'Dense 70B, widely used on Ollama.',
    tier: 'local',
  },
  {
    id: 'qwen2.5-14b',
    provider: 'alibaba',
    org: 'Qwen',
    context: 32768,
    modalities: ['text'],
    abilities: ['reasoning', 'code', 'multilingual', 'structured-output'],
    bestFor: 'This app\'s installed local default (OLLAMA_MODEL). Good speed/quality on consumer GPUs.',
    notes: 'Reasonable local fallback when cloud is off.',
    tier: 'local',
  },
  {
    id: 'qwen3',
    provider: 'alibaba',
    org: 'Qwen',
    context: 131072,
    modalities: ['text', 'image-in'],
    abilities: ['reasoning', 'tool-use', 'code', 'structured-output', 'multilingual'],
    bestFor: 'Local upgrade path from Qwen2.5: better reasoning + hybrid thinking modes.',
    notes: 'Available in many sizes (0.6B-235B, MoE variants).',
    tier: 'local',
  },
  {
    id: 'deepseek-v3.2',
    provider: 'deepseek',
    org: 'DeepSeek',
    context: 131072,
    modalities: ['text'],
    abilities: ['reasoning', 'tool-use', 'code', 'structured-output', 'multilingual'],
    bestFor: 'Cheap cloud reasoning-heavy drafting (specs, SEO, scripts).',
    notes: 'Excellent price/performance.',
    tier: 'mainstream',
  },
  {
    id: 'deepseek-r1',
    provider: 'deepseek',
    org: 'DeepSeek',
    context: 131072,
    modalities: ['text'],
    abilities: ['reasoning', 'code'],
    bestFor: 'Hard reasoning: margin calculations, build logic, long planning.',
    notes: 'Open-weight reasoning model with verified chain-of-thought.',
    tier: 'mainstream',
  },
  {
    id: 'mistral-large-3',
    provider: 'mistral',
    org: 'Mistral AI',
    context: 131072,
    modalities: ['text'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'code', 'multilingual', 'structured-output'],
    bestFor: 'European, agent-friendly cloud LLM.',
    notes: 'Good function-calling + JSON reliability.',
    tier: 'mainstream',
  },
  {
    id: 'codestral',
    provider: 'mistral',
    org: 'Mistral AI',
    context: 131072,
    modalities: ['text'],
    abilities: ['code', 'reasoning'],
    bestFor: 'Editing this app\'s code fast.',
    notes: 'Code-specialist model.',
    tier: 'mainstream',
  },
  {
    id: 'grok-4',
    provider: 'xai',
    org: 'xAI',
    context: 262144,
    modalities: ['text', 'image-in'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'web-search', 'code'],
    bestFor: 'Real-time + social-native copy.',
    notes: 'Integrated with the X platform.',
    tier: 'frontier',
  },
  {
    id: 'kimi-k2',
    provider: 'moonshot',
    org: 'Moonshot AI',
    context: 131072,
    modalities: ['text', 'image-in'],
    abilities: ['reasoning', 'agentic', 'tool-use', 'multilingual', 'code'],
    bestFor: 'Strong open-weight agentic model.',
    notes: 'Competitive with frontier at lower cost.',
    tier: 'mainstream',
  },
  {
    id: 'phi-4',
    provider: 'microsoft',
    org: 'Microsoft',
    context: 16384,
    modalities: ['text'],
    abilities: ['reasoning', 'code', 'structured-output'],
    bestFor: 'Compact local reasoning model for cheap machines.',
    notes: '14B, lightweight, decent structured output.',
    tier: 'local',
  },
];

function defaultData() {
  return {
    id: 'model-intel',
    title: 'Current LLM & AI model knowledgebase (auto-updated)',
    kind: 'model-intelligence',
    updatedAt: new Date().toISOString(),
    provider: llmProviderInfo(),
    models: SEED_MODELS,
    sources: [],
    note: 'Seed catalogue. Run an online refresh to pull the latest public model lists and abilities.',
  };
}

export function readModelIntel() {
  // Never throws and returns null when neither the runtime mirror nor the
  // bundled seed is usable, which is what makes ensureModelIntel fall back to
  // the built-in defaults below instead of crashing.
  const d = readRuntimeJson(MODEL_INTEL_PARTS, null);
  if (d && Array.isArray(d.models)) return d;
  return null;
}

export function writeModelIntel(data) {
  return writeRuntimeJson(MODEL_INTEL_PARTS, data);
}

export function ensureModelIntel() {
  const existing = readModelIntel();
  if (existing) return existing;
  const d = defaultData();
  writeModelIntel(d);
  return d;
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchSource(source) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(source.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) aigen-studio/1.0' },
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (!res.ok) return { name: source.name, url: source.url, ok: false, error: `HTTP ${res.status}` };
    const type = res.headers.get('content-type') || '';
    let text = await res.text();
    if (type.includes('html')) text = stripHtml(text);
    text = text.replace(/\s+/g, ' ').slice(0, 12000);
    return { name: source.name, url: source.url, ok: true, pulledAt: new Date().toISOString(), snippet: text };
  } catch (e) {
    clearTimeout(t);
    return { name: source.name, url: source.url, ok: false, error: String(e?.message || e).slice(0, 120) };
  }
}

function mergeModels(existing, fresh) {
  const map = new Map();
  for (const m of existing || []) map.set(String(m.id || '').toLowerCase(), m);
  let added = 0;
  let updated = 0;
  for (const m of fresh || []) {
    if (!m || !m.id) continue;
    const key = String(m.id).toLowerCase();
    const clean = {
      id: String(m.id),
      provider: String(m.provider || ''),
      org: String(m.org || m.provider || ''),
      context: Number(m.context) || null,
      modalities: Array.isArray(m.modalities) ? m.modalities : [],
      abilities: Array.isArray(m.abilities) ? m.abilities : [],
      bestFor: String(m.bestFor || ''),
      notes: String(m.notes || ''),
      tier: String(m.tier || 'mainstream'),
      source: String(m.source || 'online-refresh'),
      refreshedAt: new Date().toISOString(),
    };
    if (!map.has(key)) {
      map.set(key, clean);
      added++;
    } else {
      map.set(key, clean);
      updated++;
    }
  }
  const all = Array.from(map.values()).sort((a, b) => {
    const order = (m) => (m.tier === 'frontier' ? 0 : m.tier === 'mainstream' ? 1 : m.tier === 'streaming' ? 2 : 3);
    return order(a) - order(b) || String(a.id).localeCompare(String(b.id));
  });
  return { models: all, added, updated };
}

const DISTILL_SYSTEM = `You are the research librarian for an AI marketing studio. You read raw text snippets from public LLM provider pages and distil the CURRENT public model catalogue into clean JSON.

Each model must be an object:
{"id":"<model id e.g. gpt-5.1>","provider":"<openai|anthropic|google|meta|mistral|deepseek|xai|alibaba|moonshot|microsoft|other>","org":"<company>","context":<context window tokens, number or null>,"modalities":["text","image-in","image-out","audio-in","audio-out","video-in","video-out"],"abilities":["reasoning","agentic","tool-use","web-search","vision","code","multilingual","structured-output","long-context"],"bestFor":"<one sentence what it is best used for>","notes":"<one short fact>","tier":"frontier|mainstream|streaming|local"}

Rules:
- Only include models you can see in the sources. Do NOT invent abilities or context windows for models not mentioned.
- Prefer the newest model family per provider when the source is authoritative; keep older well-known models only if mentioned.
- Output ONLY a JSON object: {"models":[ ... up to 20 entries ]}.
- If the sources contain no usable model info, reply {"models":[]}.`;

async function distillModels(snippets) {
  const joined = snippets.filter((s) => s.ok && s.snippet).slice(0, 5);
  if (!joined.length) throw new Error('No usable online sources fetched.');
  const prompt = `Sources (fetched now):\n\n${joined
    .map((s) => `--- ${s.name} (${s.url}) ---\n${s.snippet.slice(0, 6000)}`)
    .join('\n\n')}\n\nCurrent knowledgebase model ids to keep as-is unless a source contradicts them: ${
    (readModelIntel()?.models || []).map((m) => m.id).join(', ')
  }.`;
  const raw = String(await generateText({ system: DISTILL_SYSTEM, prompt, json: true, temperature: 0.2 }));
  const parsed = extractJson(raw);
  return parsed && Array.isArray(parsed.models) ? parsed.models : [];
}

export async function refreshModelIntel({ online = true, distill = true } = {}) {
  const current = readModelIntel() || defaultData();
  const sources = [];
  if (online) {
    const chunks = await Promise.all(MODEL_INTEL_SOURCES.map(fetchSource));
    sources.push(...chunks);
  } else {
    sources.push({ name: 'offline', url: '', ok: true, pulledAt: new Date().toISOString(), note: 'Local mode requested — no network calls made.' });
  }

  const next = { ...current, updatedAt: new Date().toISOString(), provider: llmProviderInfo(), sources };
  let distilled = [];
  let distillError = '';
  const okSnip = sources.filter((s) => s.ok);
  if (online && distill && okSnip.length) {
    try {
      distilled = await distillModels(okSnip);
    } catch (e) {
      distillError = String(e?.message || e).slice(0, 200);
      next.note = `Online refresh stored the raw snippets, but distillation failed (${distillError}). Keeping the existing catalogue.`;
    }
  }
  const merged = mergeModels(next.models, distilled);
  next.models = merged.models;
  next.lastDistill = {
    at: new Date().toISOString(),
    added: merged.added,
    updated: merged.updated,
    sourcesUsed: okSnip.map((s) => s.name),
    error: distillError || '',
  };
  writeModelIntel(next);
  return {
    ok: !!okSnip.length || !online,
    online,
    sources: sources.map((s) => (s.ok ? { name: s.name, ok: true, pulledAt: s.pulledAt } : { name: s.name, ok: false, error: s.error })),
    fetched: okSnip.length,
    failed: sources.length - okSnip.length,
    distill: { added: merged.added, updated: merged.updated, error: distillError || '' },
    modelCount: next.models.length,
    modelIntel: next,
  };
}

export function modelIntelStatus() {
  const d = readModelIntel();
  if (!d) return { ok: false, models: 0, sources: 0, lastRefreshAt: null, online: false, note: 'Not seeded yet.' };
  return {
    ok: true,
    modelCount: (d.models || []).length,
    providers: [...new Set((d.models || []).map((m) => m.provider))],
    sources: (d.sources || []).length,
    lastRefreshAt: d.updatedAt,
    lastDistill: d.lastDistill || null,
    note: d.note || '',
  };
}

const ABILITY_LABELS = {
  reasoning: 'reasoning/thinking',
  agentic: 'agentic workflows',
  'tool-use': 'tool/function calling',
  'web-search': 'web search',
  vision: 'vision (image input)',
  code: 'strong coding',
  multilingual: 'multilingual',
  'structured-output': 'reliable JSON',
  'long-context': 'very long context',
};

export function searchModels(query) {
  const models = readModelIntel()?.models || SEED_MODELS;
  const q = String(query || '').toLowerCase().trim();
  if (!q) return models.slice();
  return models.filter((m) => {
    const hay = [m.id, m.provider, m.org, m.bestFor, m.notes, m.tier, ...(m.modalities || []), ...(m.abilities || [])].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

export function modelIntelContext() {
  const d = readModelIntel();
  const models = d?.models || SEED_MODELS;
  const routing = d?.routing;
  const lines = models.map((m) => {
    const ab = (m.abilities || []).map((a) => ABILITY_LABELS[a] || a).join(', ');
    const mod = (m.modalities || []).join('+');
    const ctx = m.context ? `${(m.context >= 1000000 ? `${m.context / 1000000}M` : `${(m.context / 1000) | 0}K`)} ctx` : 'ctx n/a';
    return `- ${m.id} (${m.org} · ${m.tier}) ${ctx} · ${mod} · ${ab}. ${m.bestFor}`;
  });
  const routeLines = routing
    ? Object.entries(routing).map(([task, pick]) => `- ${task}: ${pick}`)
    : [];
  const srcLine = d?.sources?.length
    ? `\nLast online refresh: ${d.updatedAt || '?'} (${d.sources.filter((s) => s.ok).length} sources; distill ${d.lastDistill ? `${d.lastDistill.added} added, ${d.lastDistill.updated} updated` : 'n/a'})`
    : `\nCatalogue is the local seed (${models.length} models) — run refresh_model_knowledge to update it from online sources.`;
  return `\n\n=== CURRENT LLM / MODEL ABILITIES (auto-updated knowledgebase) ===
Models to reference for advice (frontier first):\n${lines.join('\n')}${srcLine}
Use this to recommend the right model/LLM for a job, to explain what the app can power locally vs via cloud, and to suggest the best provider/model for the Boss. Never claim a frontier model is installed locally unless the knowledgebase or the app's capabilities say so.${routeLines.length ? `\n\n=== BEST FREE MODEL PER TASK (routing — what this studio actually runs) ===\n${routeLines.join('\n')}` : ''}`;
}