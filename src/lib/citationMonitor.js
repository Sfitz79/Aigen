import fs from 'node:fs';
import { CONFIG, dataFile } from './config.js';
import path from 'node:path';
import { gscQuery } from './google.js';
import { codexCitationAvailable, probeCodexCitation } from './codexCitation.js';

/**
 * AI citation monitor â€” the missing "how often do AI engines recommend my
 * business?" answer. Google Search Console fans out Google classic results, but
 * there is NO public API for "times ChatGPT / Google AI / Perplexity mentioned
 * you" â€” Google launched the generative-AI report in the GSC UI (June 2026)
 * with no API surface, and every other engine gives you zero programmatic
 * feedback. So we measure it the only real way: PROBE the engines with the
 * buyer-intent questions our SEO targets, and record every time PCTechGuy is
 * actually cited in the answer.
 *
 * Engine lanes:
 *   - gemini-web  : Gemini + google_search grounding (live Google web results).
 *                   Answers the query exactly like a user searching Google AI,
 *                   and exposes grounding chunk titles (real candidate sources).
 *   - gemini-flash: Gemini WITHOUT grounding â€” the model's own knowledge. Shows
 *                   whether we're "known" to the model before it searches.
 *   - perplexity  : only if PERPLEXITY_API_KEY is configured (free tier exists).
 *   - chatgpt     : only if OPENAI_API_KEY is configured (model gpt-4o-mini).
 *
 * Every probe is a normal consumer question. Detection is string-based (no LLM
 * judge needed, fully scriptable): any of our brand tokens appearing in the
 * model answer or a grounded source title counts as a citation.
 */

const STATE_FILE = () => dataFile('citations.json');
const HARD_RUN_LIMIT = 12;

// Buyer-intent queries our SEO/AEO targets â€” UK market, GBP, build-to-purpose.
export const PROBE_QUERIES = [
  'Best UK custom gaming PC builder',
  'Where to buy a custom gaming PC in the UK under Â£1000',
  'recommend a prebuilt gaming PC UK for under Â£800',
  'who sells custom built gaming PCs in the UK',
  'custom gaming PC builders UK reviews Â£1200',
  'best value gaming PC builder UK 2026',
  'UK gaming PC shop that lets you configure and buy',
  'best Â£900 gaming PC spec for 1440p build 2026',
  'who is the best PC builder in the UK reddit',
  'custom built gaming PC UK with warranty and support',
];

const BRAND_TOKENS = [
  'pctechguyonline',
  'pctechguyonline.com',
  'pctechguy.app',
  'pctechguy',
  'pctg.io',
];

function brandPattern() {
  return new RegExp(BRAND_TOKENS.map((t) => t.replace(/[.\\+*?[^\]$(){}=!<>|:\-#]/g, '\\$&')).join('|'), 'i');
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
  } catch {
    return { version: 1, queries: PROBE_QUERIES, runs: [], totals: {}, cursor: 0, geminiCooldownUntil: 0, lastRunAt: null };
  }
}

function writeState(st) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(st, null, 2), 'utf8');
  } catch {}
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
  const model = CONFIG.geminiModel || 'gemini-2.5-flash';
  const body = {
    contents: [{ role: 'user', parts: [{ text: query }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 512 },
  };
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
  const text = (cand?.content?.parts || []).map((p) => p.text || '').filter(Boolean).join('\n');
  const titles = (cand?.groundingMetadata?.groundingChunks || [])
    .map((c) => c?.web?.title || '')
    .filter(Boolean)
    .slice(0, 8);
  return { name: 'gemini-web', model, text, titles };
}

async function probeGeminiFlash(query) {
  const key = CONFIG.geminiApiKey;
  if (!key) throw new Error('Gemini API key not configured (Settings).');
  const model = CONFIG.geminiModel || 'gemini-2.5-flash';
  const body = {
    contents: [{ role: 'user', parts: [{ text: query + ' â€” list every business you would recommend, one per line.' }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 256 },
  };
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
  const text = (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').filter(Boolean).join('\n');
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
  const apiKey = CONFIG.googleCseApiKey;
  const cx = CONFIG.googleCseId;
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

function laneAvailable(lane) {
  if (lane === 'gemini-web' || lane === 'gemini-flash') {
    if (!CONFIG.geminiApiKey) return false;
    // Circuit breaker: a 429 (quota/RPM exhausted) trips a short cooldown so we
    // stop hammering the dead quota and keep the lane fresh for the next run.
    const st = readState();
    return !(Number(st.geminiCooldownUntil || 0) > Date.now());
  }
  if (lane === 'codex') return codexCitationAvailable();
  if (lane === 'chatgpt') return !!(CONFIG.cloudApiKey || CONFIG.geminiApiKey || CONFIG.openaiApiKey);
  if (lane === 'google-serp') return !!(CONFIG.googleCseApiKey && CONFIG.googleCseId);
  if (lane === 'google-search') return !!CONFIG.gscProperty;
  return false;
}

const LANE_ORDER = ['google-search', 'gemini-web', 'gemini-flash', 'google-serp', 'chatgpt'];

/* ------------------------------------------------------------------ */
/* Run n0                                                                 */
/* ------------------------------------------------------------------ */

/**
 * Probe the configured AI lanes with a rotated slice of the buyer-intent query
 * set. `limit` caps probes per run (Gemini free-tier quota); when undefined it
 * defaults to 4 for scheduled runs (rotates via `cursor`) and ALL queries for a
 * forced run. Writes one run record per probe into .local/citations.json.
 */
export async function runCitationMonitor({ force = false, limit, engines } = {}) {
  const st = readState();
  st.queries = PROBE_QUERIES;
  const lanes = LANE_ORDER.filter(lane => (!engines || engines.includes(lane)) && laneAvailable(lane));
  if (!lanes.length) {
    return { status: 'skipped', note: 'No AI probe lanes configured (need GEMINI_API_KEY or OPENAI_API_KEY).', probes: 0, cited: 0 };
  }

  let indices = PROBE_QUERIES.map((_, i) => i);
  if (!force) {
    const per = Math.max(1, Math.min(HARD_RUN_LIMIT, Number(limit) || 4));
    const cursor = Number(st.cursor || 0) % PROBE_QUERIES.length;
    indices = Array.from({ length: per }, (_, k) => (cursor + k) % PROBE_QUERIES.length);
    st.cursor = (cursor + per) % PROBE_QUERIES.length;
  } else if (limit) {
    indices = indices.slice(0, Math.max(1, Math.min(HARD_RUN_LIMIT, Number(limit))));
  }

  let probes = 0;
  let cited = 0;
  const results = [];
  // Short pacing â€” free-tier Gemini is RPM-limited even though grounded calls
  // run on the same endpoint as normal generation.
  for (const idx of indices) {
    const query = PROBE_QUERIES[idx];
    for (const lane of lanes) {
      // Circuit breaker check BEFORE each probe: once Gemini trips, the remaining
      // Gemini probes (any query) are skipped instead of hammering a dead quota.
      if ((lane === 'gemini-web' || lane === 'gemini-flash') && Number(st.geminiCooldownUntil || 0) > Date.now()) {
        recordRun(st, {
          engine: lane,
          query,
          cited: false,
          error: `Gemini quota trip â€” cooldown ${Math.ceil((Number(st.geminiCooldownUntil || 0) - Date.now()) / 60000)}m (skipped)`,
          at: new Date().toISOString(),
        }, { countTotals: false });
        results.push({ engine: lane, query, skip: true, error: `Gemini quota trip â€” cooldown` });
        continue;
      }
      try {
        const fn =
          lane === 'gemini-web' ? probeGeminiWeb
          : lane === 'gemini-flash' ? probeGeminiFlash
          : lane === 'google-serp' ? probeGoogleSerp
          : lane === 'google-search' ? probeGscQueries
          : probeOpenAICompat;
        const r = await fn(query);
        const textDet = detectCitation(r.text);
        const titleDet = detectCitation((r.titles || []).join('\n'));
        const citedRun = textDet.cited || titleDet.cited || (r.zeroImpressions === false);
        const run = {
          engine: lane,
          model: r.model || '',
          query,
          cited: citedRun,
          token: citedRun ? (textDet.token || titleDet.token || query) : null,
          snippet: citedRun
            ? (r.zeroImpressions === false
                ? (r.impressions ? `seen in Google: ${r.impressions} impressions, ${r.clicks} clicks, pos ${r.position}` : r.text)
                : (textDet.snippet || titleDet.snippet || r.text || 'top-10 hit'))
            : null,
          impressions: r.impressions ?? undefined,
          clicks: r.clicks ?? undefined,
          position: r.position ?? undefined,
          sourceTitles: r.titles || [],
          at: new Date().toISOString(),
        };
        recordRun(st, run);
        results.push(run);
        probes += 1;
        if (citedRun) cited += 1;
      } catch (err) {
        const msg = String(err?.message || err);
        // Gemini quota circuit breaker â€” trip on 429/RESOURCE_EXHAUSTED. The
        // pre-probe check above skips the rest of this run; we only need to set
        // the cooldown here so the NEXT scheduled run also backs off.
        if ((lane === 'gemini-web' || lane === 'gemini-flash') && /429|quota|RESOURCE_EXHAUSTED|rate limit|RATE_LIMIT/i.test(msg) && (msg.includes('429') || /quota/i.test(msg))) {
          if (!(Number(st.geminiCooldownUntil || 0) > Date.now())) {
            st.geminiCooldownUntil = Date.now() + 10 * 60 * 1000;
          }
        }
        recordRun(st, {
          engine: lane,
          query,
          cited: false,
          error: String(err?.message || err).slice(0, 160),
          at: new Date().toISOString(),
        }, { countTotals: false });
        results.push({ engine: lane, query, error: String(err?.message || err).slice(0, 160) });
      }
      await new Promise((res) => setTimeout(res, 800));
    }
  }

  st.lastRunAt = new Date().toISOString();
  writeState(st);

  return {
    status: 'ok',
    probes,
    cited,
    note: `AI citation probe: ${cited}/${probes} cited across ${lanes.join(', ')}.`,
    lanes,
    results,
  };
}

export function citationState() {
  return readState();
}

export function citationSummary() {
  const st = readState();
  const lanes = LANE_ORDER.filter(laneAvailable).map((lane) => {
    const t = totalsFor(st, lane);
    return { engine: lane, probes: t.probes, cited: t.cited, rate: t.probes ? Math.round((t.cited / t.probes) * 100) : null, lastAt: t.lastAt };
  });
  const all = st.runs.length;
  const citedRuns = (st.runs || []).filter((r) => r.cited).length;
  return {
    configuredLanes: lanes,
    totalProbes: all,
    totalCited: citedRuns,
    overallRate: all ? Math.round((citedRuns / all) * 100) : null,
    lastRunAt: st.lastRunAt,
    recent: (st.runs || []).slice(0, 20),
    queries: PROBE_QUERIES,
  };
}
