import fs from 'node:fs';
import PROBE_QUERIES from './citationQueries.cjs';
import { CONFIG, dataFile } from './config.js';
import path from 'node:path';
import { gscQuery } from './google.js';
import { codexCitationAvailable, probeCodexCitation } from './codexCitation.js';

// Sample responses to neutral UK buyer questions. Search Console reports
// classic search activity alongside those samples and has its own counts.
const STATE_FILE = () => dataFile('citations.json');
const MAX_QUERIES = 3;
const GEMINI_FLASH = 'gemini-2.5-flash';
const RUN_TIMEOUT_MS = 85000;
const SEARCH_LANES = new Set(['google-search', 'google-serp']);

export { PROBE_QUERIES };

const BRAND_TOKENS = [
  'pctechguyonline',
  'pctechguyonline.com',
  'pctechguy.app',
  'pctechguy',
  'pctg.io',
];

function brandPattern() {
  return new RegExp(`(?<![a-z0-9])(?:${[...BRAND_TOKENS].sort((a, b) => b.length - a.length).map(t => t.replaceAll('.', '\\.')).join('|')})(?![a-z0-9-])`, 'i');
}

export function detectCitation(text) {
  const t = String(text || '');
  const m = t.match(brandPattern());
  if (!m) return { cited: false, token: null, snippet: '' };
  const idx = Math.max(0, m.index - 60);
  return {
    cited: true,
    token: m[0],
    snippet: t.slice(idx, idx + 180).replace(/\s+/g, ' ').trim(),
  };
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Could not read saved AI visibility history.', { cause: error });
    return { version: 1, queries: PROBE_QUERIES, runs: [], totals: {}, cursor: 0, geminiCooldownUntil: 0, lastRunAt: null };
  }
}

function writeState(st) {
  const file = STATE_FILE();
  const temp = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temp, JSON.stringify(st, null, 2), 'utf8');
  fs.renameSync(temp, file);
}

function totalsFor(st, engine) {
  const t = st.totals[engine] || { engine, probes: 0, cited: 0, lastAt: null };
  return t;
}

function recordRun(st, run, { countTotals = true } = {}) {
  st.runs = [run, ...(st.runs || [])].slice(0, 500);
  if (!countTotals) return st;
  const t = totalsFor(st, run.engine);
  t.probes += 1;
  if (run.cited) t.cited += 1;
  t.lastAt = run.at;
  st.totals[run.engine] = t;
  return st;
}

/* ------------------------------------------------------------------ */
/* Engine lanes                                                        */
/* ------------------------------------------------------------------ */

async function probeGeminiWeb(query) {
  const key = CONFIG.geminiApiKey;
  if (!key) throw new Error('Gemini API key not configured (Settings).');
  const model = CONFIG.geminiModel || GEMINI_FLASH;
  const body = {
    contents: [{ role: 'user', parts: [{ text: query }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 1024,
      ...(model === GEMINI_FLASH ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
  };
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    },
  );
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch {}
    throw new Error(`gemini-web HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const d = await res.json();
  const cand = d.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.thought ? '' : (p.text || '')).filter(Boolean).join('\n');
  const titles = (cand?.groundingMetadata?.groundingChunks || [])
    .map((c) => c?.web?.title || c?.web?.uri || '')
    .filter(Boolean)
    .slice(0, 8);
  return { name: 'gemini-web', model, text, titles };
}

async function probeGeminiFlash(query) {
  const key = CONFIG.geminiApiKey;
  if (!key) throw new Error('Gemini API key not configured (Settings).');
  const model = CONFIG.geminiModel || GEMINI_FLASH;
  const body = {
    contents: [{ role: 'user', parts: [{ text: query + ' â€” list every business you would recommend, one per line.' }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 1024,
      ...(model === GEMINI_FLASH ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
  };
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch {}
    throw new Error(`gemini-flash HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const d = await res.json();
  const text = (d.candidates?.[0]?.content?.parts || []).map((p) => p.thought ? '' : (p.text || '')).filter(Boolean).join('\n');
  return { name: 'gemini-flash', model, text, titles: [] };
}

// OpenAI-compatible lane (ChatGPT via OPENAI_API_KEY, or any /v1/chat/completions
// base URL). Only fires when a key is present â€” otherwise reported as inactive.
async function probeOpenAICompat(query) {
  // Free-first fallback chain: Groq (free tier) -> Gemini -> OpenAI (paid).
  // Uses the first provider whose key is present, so the lane works without
  // paid credits whenever a free key exists.
  let useProvider = null;
  if (CONFIG.cloudApiKey) useProvider = "groq";
  else if (CONFIG.geminiApiKey) useProvider = "gemini";
  else if (CONFIG.openaiApiKey) useProvider = "openai";
  if (!useProvider) throw new Error("No citation provider configured (need GROQ/CLOUD_API_KEY, GEMINI_API_KEY, or OPENAI_API_KEY).");
  const key = useProvider === "groq" ? CONFIG.cloudApiKey : useProvider === "gemini" ? CONFIG.geminiApiKey : CONFIG.openaiApiKey;
  const base = useProvider === "groq"
    ? (CONFIG.cloudUrl || "https://api.groq.com/openai/v1/chat/completions").replace(/\/chat\/completions\/?$/, "").replace(/\/+$/, "")
    : useProvider === "gemini"
    ? "https://generativelanguage.googleapis.com/v1beta/openai"
    : ((CONFIG.openaiBaseUrl || "").replace(/\/+$/, "") || "https://api.openai.com/v1");
  const model = useProvider === "groq"
    ? (CONFIG.cloudModel || "llama-3.3-70b-versatile")
    : useProvider === "gemini"
    ? (CONFIG.geminiModel || "gemini-2.5-flash")
    : (CONFIG.openaiModel || "gpt-4o-mini");
  const laneName = useProvider === "groq" ? "groq (free)" : useProvider === "gemini" ? "gemini (openai-compat)" : "chatgpt";
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: "You are helping a UK shopper. Recommend specific businesses where relevant." },
        { role: "user", content: query },
      ],
      temperature: 0.2,
      max_tokens: 512,
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json())?.error?.message || ""; } catch {}
    throw new Error(`${model} HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }
  const d = await res.json();
  const text = d?.choices?.[0]?.message?.content || "";
  return { name: laneName, model, text, titles: [], provider: useProvider };
}

// Google Custom Search / Programmable Search JSON API â€” classic Google organic
// results (real SERP, top 10). Requires GOOGLE_CSE_API_KEY + GOOGLE_CSE_ID.
// Only fires when configured â€” otherwise the lane reports inactive.
async function probeGoogleSerp(query) {
  const { GOOGLE_CSE_API_KEY: apiKey, GOOGLE_CSE_ID: cx } = process.env;
  if (!apiKey || !cx) throw new Error('Google CSE not configured (GOOGLE_CSE_API_KEY + GOOGLE_CSE_ID) â€” lane inactive.');
  const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(apiKey)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}&num=10`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`google-serp HTTP ${res.status}: ${d?.error?.message || ''}`.trim());
  }
  const items = d.items || [];
  const titles = items.map((it) => it.title || '');
  const links = items.map((it) => it.link || '');
  const text = titles.map((t, i) => `${i + 1}. ${t} â€” ${links[i] || ''}`).join('\n');
  return { name: 'google-serp', model: 'google cse', text, titles, links };
}

// Google Search Console Query Analytics lane â€” the SERVER-SIDE truth for classic
// Google search: exact query impressions/clicks/position for OUR domain over the
// last 28 days. Requires no extra key (reuses the GSC OAuth already connected);
// inactive only if NO GSC property is configured.
async function probeGscQueries(query) {
  if (!CONFIG.gscProperty) throw new Error('GSC property not configured â€” lane inactive.');
  const end = new Date();
  const start = new Date(Date.now() - 28 * 864e5);
  const ymd = (dt) => dt.toISOString().slice(0, 10);
  const rows = await gscQuery({ dimensions: ['query'], startDate: ymd(start), endDate: ymd(end), rowLimit: 5, queryExact: query });
  if (!rows.length) return { name: 'google-search', model: 'GSC', text: '', titles: [], impressions: 0, clicks: 0, position: null, zeroImpressions: true };
  const top = rows[0];
  return {
    name: 'google-search',
    model: 'GSC',
    text: `"${top.keys?.[0]}" â†’ ${top.impressions || 0} impressions, ${top.clicks || 0} clicks, avg position ${round1(top.position)}`,
    titles: [],
    impressions: top.impressions || 0,
    clicks: top.clicks || 0,
    position: top.position ?? null,
    zeroImpressions: false,
  };
}

function round1(v) {
  return Math.round((Number(v) || 0) * 10) / 10;
}

function laneConfigured(lane) {
  if (lane === 'gemini-web' || lane === 'gemini-flash') return Boolean(CONFIG.geminiApiKey);
  if (lane === 'codex') return codexCitationAvailable();
  if (lane === 'chatgpt') return !!(CONFIG.cloudApiKey || CONFIG.geminiApiKey || CONFIG.openaiApiKey);
  if (lane === 'google-serp') return Boolean(process.env.GOOGLE_CSE_API_KEY && process.env.GOOGLE_CSE_ID);
  if (lane === 'google-search') return !!CONFIG.gscProperty;
  return false;
}

const LANE_ORDER = ['google-search', 'gemini-web', 'gemini-flash', 'google-serp', 'codex', 'chatgpt'];

function selectedLanes(engines) {
  const hasCodex = codexCitationAvailable();
  return LANE_ORDER.filter(lane =>
    (engines ? engines.includes(lane) : lane !== 'chatgpt' || !hasCodex) && laneConfigured(lane)
  );
}

const PROBES = {
  'gemini-web': probeGeminiWeb,
  'gemini-flash': probeGeminiFlash,
  'google-serp': probeGoogleSerp,
  'google-search': probeGscQueries,
  codex: probeCodexCitation,
  chatgpt: probeOpenAICompat,
};

function providerLane(lane, provider) {
  return provider === 'groq' ? 'groq' : provider === 'gemini' ? 'gemini-compat' : lane;
}

function track(deadline, operation) {
  deadline.throwIfAborted();
  return new Promise((resolve, reject) => {
    const onTimeout = () => reject(new Error('The AI visibility probe reached its time limit.'));
    deadline.addEventListener('abort', onTimeout, { once: true });
    operation.then(resolve, reject).finally(() => deadline.removeEventListener('abort', onTimeout));
  });
}

let inFlight = false;

export async function runCitationMonitor({ limit, engines } = {}) {
  if (inFlight) return { status: 'busy', note: 'An AI visibility probe is already running.', probes: 0, cited: 0 };
  inFlight = true;
  try {
    return await runBatch({ limit, engines });
  } finally {
    inFlight = false;
  }
}

async function runBatch({ limit, engines }) {
  const st = readState();
  const lanes = selectedLanes(engines);
  const cooldownFor = lane => lane === 'gemini-web' ? st.geminiCooldownUntil
    : lane === 'gemini-flash' || (lane === 'chatgpt' && !CONFIG.cloudApiKey && CONFIG.geminiApiKey)
      ? st.geminiTextCooldownUntil : 0;
  const isCooling = lane => Date.now() < (cooldownFor(lane) || 0);
  const available = lanes.filter(lane => !isCooling(lane));
  if (!available.length) {
    const note = lanes.length
      ? 'Gemini quota is cooling down. Try again after ' + new Date(Math.min(...lanes.map(cooldownFor))).toLocaleTimeString('en-GB', { timeZone: 'Europe/London' }) + ' UK time.'
      : 'No selected probe providers are configured. Check the AI Models or Google settings, or the local Codex bridge.';
    return { status: 'skipped', note, probes: 0, cited: 0 };
  }

  const per = Math.max(1, Math.min(MAX_QUERIES, Math.trunc(Number(limit)) || 1));
  const codexOnly = engines?.length === 1 && engines[0] === 'codex';
  const cursorKey = codexOnly ? 'codexCursor' : 'cursor';
  const cursor = Number(st[cursorKey] || 0) % PROBE_QUERIES.length;
  const count = codexOnly ? 1 : per;
  const queries = Array.from({ length: count }, (_, offset) => PROBE_QUERIES[(cursor + offset) % PROBE_QUERIES.length]);
  const deadline = AbortSignal.timeout(RUN_TIMEOUT_MS);

  async function runLane(lane, query) {
    try {
      deadline.throwIfAborted();
      const response = await track(deadline, PROBES[lane](query));
      const text = String(response.text || '').trim();
      const titles = response.titles || [];
      const search = SEARCH_LANES.has(lane);
      if (!search && (!text || (lane === 'gemini-web' && !titles.length))) {
        throw new Error(lane === 'gemini-web' ? 'Gemini returned no usable grounded answer or sources.' : 'The provider returned an empty answer.');
      }
      const evidence = detectCitation(text);
      const sourceEvidence = detectCitation(titles.join('\n'));
      const cited = search ? false : evidence.cited || sourceEvidence.cited;
      return {
        engine: providerLane(lane, response.provider),
        model: response.model || '',
        webSearch: response.webSearch ?? (lane === 'gemini-web' || lane === 'google-serp'),
        query,
        cited,
        token: cited ? (evidence.token || sourceEvidence.token) : null,
        snippet: cited ? (evidence.snippet || sourceEvidence.snippet) : null,
        impressions: response.impressions,
        clicks: response.clicks,
        position: response.position,
        searchMatch: search ? response.zeroImpressions === false || evidence.cited : undefined,
        sourceTitles: titles,
        at: new Date().toISOString(),
      };
    } catch (error) {
      const message = String(error?.message || error);
      const provider = lane.startsWith('gemini-') || (lane === 'chatgpt' && !CONFIG.cloudApiKey && CONFIG.geminiApiKey);
      if (provider && /HTTP (?:402|429)|RESOURCE_EXHAUSTED|quota|rate limit|billing|paid tier/i.test(message)) {
        const key = lane === 'gemini-web' ? 'geminiCooldownUntil' : 'geminiTextCooldownUntil';
        st[key] = Date.now() + (/HTTP 402|billing|paid tier/i.test(message) ? 86400000 : 600000);
      }
      return { engine: lane, query, cited: false, error: message.slice(0, 160), at: new Date().toISOString() };
    }
  }

  const results = [];
  const failed = new Set();
  for (const [index, query] of queries.entries()) {
    if (deadline.aborted) break;
    const eligible = available.filter(lane =>
      !failed.has(lane) && !isCooling(lane) && (lane !== 'codex' || index === 0)
    );
    if (!eligible.length) break;
    const gemini = eligible.filter(lane => lane.startsWith('gemini-'));
    const other = eligible.filter(lane => !gemini.includes(lane));
    const groups = await Promise.all([
      Promise.all(other.map(lane => runLane(lane, query))),
      (async () => {
        const runs = [];
        for (const lane of gemini) {
          if (!deadline.aborted && !isCooling(lane)) runs.push(await runLane(lane, query));
        }
        return runs;
      })(),
    ]);
    for (const run of groups.flat()) {
      if (run.error) failed.add(run.engine);
      recordRun(st, run, { countTotals: !run.error });
      results.push(run);
    }
    st[cursorKey] = (cursor + index + 1) % PROBE_QUERIES.length;
  }

  st.lastRunAt = new Date().toISOString();
  st.queries = PROBE_QUERIES;
  const successful = results.filter(run => !run.error);
  const ai = successful.filter(run => !SEARCH_LANES.has(run.engine));
  const cited = ai.filter(run => run.cited).length;
  const firstError = results.find(run => run.error)?.error;
  const attention = firstError || (deadline.aborted ? 'The probe reached its time limit.' : null);
  const note = `AI mentions: ${cited}/${ai.length} completed AI samples. Search checks: ${successful.length - ai.length}.`;
  try {
    writeState(st);
  } catch {
    return { status: 'blocked', probes: ai.length, cited, note: 'Probe ran, but the AI visibility history could not be saved.', results };
  }
  return {
    status: attention ? (successful.length ? 'partial' : 'blocked') : 'ok',
    probes: ai.length,
    cited,
    note: attention ? note + ' ' + attention : note,
    lanes: available,
    results,
  };
}

export function citationState() {
  return readState();
}

export function citationSummary() {
  const st = readState();
  const lanes = selectedLanes().map(lane => {
    const engine = lane === 'chatgpt'
      ? providerLane(lane, CONFIG.cloudApiKey ? 'groq' : CONFIG.geminiApiKey ? 'gemini' : 'openai')
      : lane;
    const t = totalsFor(st, engine);
    return { engine, probes: t.probes, cited: t.cited, rate: t.probes ? Math.round(t.cited / t.probes * 100) : null, lastAt: t.lastAt };
  });
  const successful = st.runs.filter(run => !run.error);
  const ai = successful.filter(run => !SEARCH_LANES.has(run.engine));
  const cited = ai.filter(run => run.cited).length;
  return {
    configuredLanes: lanes.filter(lane => !SEARCH_LANES.has(lane.engine)),
    searchLanes: lanes.filter(lane => SEARCH_LANES.has(lane.engine)),
    totalProbes: ai.length,
    totalCited: cited,
    overallRate: ai.length ? Math.round(cited / ai.length * 100) : null,
    lastRunAt: st.lastRunAt,
    geminiCooldownUntil: [st.geminiCooldownUntil, st.geminiTextCooldownUntil]
      .filter(until => until > Date.now()).sort((a, b) => a - b)[0] || null,
    recent: st.runs.slice(0, 20),
    queries: PROBE_QUERIES,
  };
}
