import fs from 'node:fs';
import { resolveModel, ollamaOptions, ollamaThinking } from './modelRouter.js';
import path from 'node:path';
import { CONFIG, dataDir } from './config.js';

/* ------------------------------------------------------------------ */
/* Gemini quota circuit breaker                                        */
/* ------------------------------------------------------------------ */
// The free Gemini tier 429s hard (RPM/TPM quota). Throwing into the existing
// Ollama fallback already keeps the app alive, but without a breaker every
// batch call burns a failed round-trip hammering the quota first. When Gemini
// trips, we skip it and go straight to Ollama for a cooldown window, then
// half-open and retry once so the pool self-heals when quota resets.

// dataDir() -> <cwd>/.local locally (unchanged), writable temp dir on Vercel.
// Writing the circuit-breaker state into /var/task would throw EROFS exactly
// when Gemini is already failing, masking the real error behind a 500.
const CIRCUIT_FILE = path.join(dataDir(), 'llm-circuit.json');
const GEMINI_COOLDOWN_MS = 15 * 60 * 1000;

function loadCircuit() {
  try {
    const raw = fs.readFileSync(CIRCUIT_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Number.isFinite(parsed.openUntil)) return parsed;
  } catch {}
  return { openUntil: 0, failCount: 0, note: '' };
}

let geminiBreaker = loadCircuit();

function persistCircuit() {
  try {
    fs.mkdirSync(path.dirname(CIRCUIT_FILE), { recursive: true });
    fs.writeFileSync(CIRCUIT_FILE, JSON.stringify(geminiBreaker, null, 2), 'utf8');
  } catch {}
}

function geminiBlocked() {
  return Date.now() < geminiBreaker.openUntil;
}

function geminiTripped(note) {
  const backoff = Math.min(15 * 60 * 1000, 5 * 60 * 1000 * (geminiBreaker.failCount + 1));
  geminiBreaker = { openUntil: Date.now() + backoff, failCount: geminiBreaker.failCount + 1, note: String(note || '').slice(0, 120), at: new Date().toISOString() };
  persistCircuit();
}

function geminiRecovered() {
  if (geminiBreaker.failCount > 0) {
    geminiBreaker = { openUntil: 0, failCount: 0, note: '', at: null };
    persistCircuit();
  }
}

function geminiBreakerStatus() {
  const blocked = geminiBlocked();
  return { blocked, until: blocked ? geminiBreaker.openUntil : 0, failCount: geminiBreaker.failCount, note: blocked ? geminiBreaker.note || '' : '' };
}

export function llmBreakerStatus() {
  return { gemini: geminiBreakerStatus() };
}

// True only for a 429 / quota-exhausted reply, not generic 4xx/5xx.
function isGeminiQuotaError(res, errBody) {
  if (res && res.status === 429) return true;
  const status = String(errBody?.error?.status || '');
  return /RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(status) && String(errBody?.error?.message || '').toLowerCase().includes('quota');
}

export function extractJson(text) {
  const t = String(text || '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch {}
  }
  const as = t.indexOf('[');
  const ae = t.lastIndexOf(']');
  if (as >= 0 && ae > as) {
    try {
      return JSON.parse(t.slice(as, ae + 1));
    } catch {}
  }
  return null;
}

/**
 * Extracts MULTIPLE consecutive top-level JSON values (objects or arrays) from a model reply.
 * Models that run several tools at once reply with one JSON object per line; a single
 * extractJson() would slice from the first `{` to the last `}` and fail to parse. This
 * scans brace balance (string-aware) so nested args parse correctly.
 */
export function extractJsonBatch(text) {
  const t = String(text || '');
  if (!t.trim()) return [];
  const first = t.trim()[0];
  if (first === '[') {
    const arr = extractJson(t);
    return Array.isArray(arr) ? arr : [];
  }
  const out = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      continue;
    }
    if (c === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        try {
          out.push(JSON.parse(t.slice(start, i + 1)));
        } catch {}
        start = -1;
      }
    }
  }
  return out;
}

// A caller-supplied `model` string may come from the Studio UI as an Ollama
// tag (e.g. settings.ollamaModel) even when the active provider is Gemini.
// Sending "qwen2.5:14b-instruct" to the Gemini endpoint 404s and would silently
// downgrade generations back to Ollama. Only trust a model string that is NOT
// an Ollama-style tag for native Gemini calls.
function isOllamaTag(model) {
  return typeof model === 'string' && /[:/\\]/.test(model);
}

/**
 * Ollama is a DEVELOPMENT dependency only.
 *
 * A Vercel Function cannot reach a loopback address on the Boss's machine:
 * 127.0.0.1 inside a Function IS the Function's own container. Probed live on
 * 2026-09-30 from a production Function -> TypeError ECONNREFUSED in 20ms.
 * So when OLLAMA_URL is loopback, attempting it as a fallback is a doomed
 * round-trip that manufactures a second misleading error on top of the real
 * one. Skip it, and say plainly why.
 *
 * Returning a string means "skip, and this is the reason"; null means "try it".
 */
function ollamaStructuralBlock() {
  let parsed;
  try {
    parsed = new URL(CONFIG.ollamaUrl);
  } catch {
    return `OLLAMA_URL is not a valid URL ("${CONFIG.ollamaUrl}").`;
  }
  const host = parsed.hostname;
  if (process.env.VERCEL === '1') {
    const loopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '0.0.0.0';
    if (loopback) {
      return `Ollama at ${CONFIG.ollamaUrl} is unreachable from a Vercel Function (${host} is the Function's own loopback). Point OLLAMA_URL at the Cloudflare tunnel host (https://ollama.pctechguyonline.com) and set OLLAMA_TUNNEL_TOKEN.`;
    }
    // A remote host is routable, so it is allowed - but ONLY if a token is set,
    // because the tunnel proxy refuses everything without one.
    if (!CONFIG.ollamaTunnelToken) {
      return `Ollama at ${CONFIG.ollamaUrl} is remote but OLLAMA_TUNNEL_TOKEN is empty, so the tunnel proxy will answer 401. Set OLLAMA_TUNNEL_TOKEN to the value in %TEMP%\\ollama-tunnel-token.txt.`;
    }
    return null;
  }
  return null;
}

/**
 * Headers for any Ollama request.
 *
 * The tunnel proxy requires `Authorization: Bearer <token>` on every /api/* call
 * and answers a bare 401 without it - which reads exactly like an outage, so it
 * was worth centralising rather than adding a header at each of the four call
 * sites and hoping they all got it.
 *
 * A loopback Ollama gets NO auth header: sending one to a local server that does
 * not expect it is at best noise and at worst a rejected request.
 */
export function ollamaHeaders(extra = {}) {
  const headers = { 'Content-Type': 'application/json', ...extra };
  try {
    const host = new URL(CONFIG.ollamaUrl).hostname;
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    if (!isLoopback && CONFIG.ollamaTunnelToken) {
      headers.Authorization = `Bearer ${CONFIG.ollamaTunnelToken}`;
    }
  } catch {
    /* leave headers as-is; ollamaStructuralBlock() reports the bad URL */
  }
  return headers;
}

// True when the caller cancelled (client hung up). Retrying after an abort only
// burns quota and time, so the chain must bail immediately.
function isAbort(err, signal) {
  if (!signal?.aborted) return false;
  return /abort/i.test(String(err?.name || '')) || true;
}


function openAIMessages({ system, prompt }) {
  return [
    { role: 'system', content: system },
    { role: 'user', content: prompt },
  ];
}

/* ------------------------------------------------------------------ */
/* Ordered provider chain                                              */
/* ------------------------------------------------------------------ */
// Historically: try the configured provider, and if it fails fall back to
// Ollama. On Vercel that fallback is a loopback address inside the Function,
// so it always fails too - and the resulting message ("Ollama fallback also
// failed") buried the real cause under a second, meaningless error. Probed
// live 2026-09-30: ECONNREFUSED in 20ms.
//
// The chain is now ordered, reachability-aware, and each skip states its
// reason, so a total failure names every provider and why each was passed over.

function providerReason(id) {
  if (id === 'gemini') {
    if (!CONFIG.geminiApiKey) return 'GEMINI_API_KEY not set';
    const b = geminiBreakerStatus();
    if (b.blocked) return `quota cooldown, ${Math.ceil((b.until - Date.now()) / 60000)}m remaining`;
    return '';
  }
  if (id === 'gateway') return CONFIG.aiGatewayKey ? '' : 'AI_GATEWAY_API_KEY not set';
  if (id === 'cloud') return CONFIG.cloudApiKey && CONFIG.cloudUrl ? '' : 'CLOUD_API_URL/CLOUD_API_KEY not set';
  return '';
}

function buildChain(provider, runners) {
  const primary =
    provider === 'gemini' ? 'gemini'
      : provider === 'ai-gateway' || provider === 'gateway' ? 'gateway'
        : provider === 'openai' || provider === 'cloud' ? 'cloud'
          : 'ollama';

  const ids = [primary];
  // MEASURED 2026-10-11: with primary === 'ollama' the chain used to be EXACTLY
  // ['ollama'] - nothing was appended. The whole guard sat behind
  // `if (primary !== 'ollama')`, so choosing Ollama removed the fallback chain
  // instead of just reordering it. Live confirmation from the running container:
  // llmProviderInfo().alternates was [] after switching the provider to Ollama.
  //
  // That is a single point of failure on the one provider that can die with the
  // machine: the Ollama service stopped, the host rebooted mid-job, or the
  // host.docker.internal bridge went down, and EVERY Genie call failed at once -
  // auto-pilot, workforce, quality gate, marketing drafts. Ollama is local, so
  // it is correctly tried FIRST, but it must no longer be the only choice.
  //
  // Order is deliberate: local first (free, private, no latency), then the
  // OpenAI-compatible cloud slot (CLOUD_API_URL/CLOUD_API_KEY), then the Vercel
  // AI Gateway, then Gemini last.
  if (primary !== 'cloud') ids.push('cloud');
  if (primary !== 'gateway') ids.push('gateway');
  // Gemini is a fallback only when it is NOT the provider and Ollama is not
  // carrying the chain. If the owner has moved to Ollama as the primary, the
  // free tier is quota-dead anyway (measured: 20 requests/day, hard 429), so
  // putting it in the outage path would only add a doomed round-trip to the
  // exact scenario this fallback exists to survive. Set LLM_GEMINI_FALLBACK=1 to
  // opt back in.
  const allowGemini = String(process.env.LLM_GEMINI_FALLBACK || '') === '1';
  if (primary !== 'gemini' && primary !== 'ollama' && (CONFIG.geminiApiKey || allowGemini) && primary !== 'ollama') {
    ids.push('gemini');
  }
  if (primary !== 'ollama') ids.push('ollama');

  return ids.map((id) => {
    const reason = id === 'ollama' ? (ollamaStructuralBlock() || '') : providerReason(id);
    return { id, reason, run: reason ? null : runners[id] };
  });
}

function describeFailure(entry, err) {
  return entry.skip
    ? `${entry.id} skipped (${entry.reason})`
    : `${entry.id} failed: ${err && err.message ? err.message : String(err)}`;
}


async function callOpenAICompatible(endpoint, key, model, { system, prompt, json, temperature, maxTokens }) {
  const body = {
    model,
    messages: openAIMessages({ system, prompt }),
    temperature,
    stream: false,
    ...(json ? { response_format: { type: 'json_object' } } : {}),
    max_tokens: maxTokens,
  };
  let res;
  for (let attempt=0; attempt<3; attempt++) {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    if (res.ok) break;
    let detail = '';
    try { const err=await res.json();detail=err?.error?.message||err?.message||''; } catch {}
    if (res.status===429 && attempt<2) {
      const header=Number(res.headers.get('retry-after'));
      const named=String(detail).match(/try again in\s*([\d.]+)\s*(ms|s|m)/i);
      const namedMs=named?Number(named[1])*(named[2].toLowerCase()==='ms'?1:named[2].toLowerCase()==='m'?60000:1000):0;
      const waitMs=Math.max(1000,Math.min(60000,(Number.isFinite(header)&&header>0?header*1000:namedMs)||60000));
      console.warn(`[llm] cloud rate limit; retrying in ${Math.ceil(waitMs/1000)} seconds (${attempt+1}/2).`);
      await new Promise(resolve=>setTimeout(resolve,waitMs+250));
      continue;
    }
    throw new Error(`Cloud API ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? '';
}

/** Explicit cloud-only text path for Muse; never changes Genie's provider chain. */
export async function generateCloudApiText({ system, prompt, temperature = 0.4, maxTokens = 600 }) {
  const reason = providerReason('cloud');
  if (reason) throw new Error('Muse cloud API is unavailable: ' + reason);
  return callOpenAICompatible(CONFIG.cloudUrl, CONFIG.cloudApiKey, CONFIG.cloudModel, {
    system, prompt, temperature, maxTokens, json: false,
  });
}

async function callGemini(endpoint, key, model, { system, prompt, json, noThinking, temperature, maxTokens, signal }) {
  const parts = [];
  if (system) parts.push({ text: system });
  parts.push({ text: prompt });
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      ...(json ? { responseMimeType: 'application/json' } : {}),
      // Thinking models (e.g. gemini-3.6-flash) burn maxOutputTokens on
      // internal thoughts before producing text — with a tight judge budget
      // that means finishReason MAX_TOKENS and NO answer (fail-closed 0/100
      // gates downstream). Structured JSON verdicts don't need chain-of-thought:
      // cap the thinking budget at 0 for json (and noThinking tool-round) requests.
      ...(json || noThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };
  const sep = endpoint.includes('?') ? '&' : '?';
  const url = `${endpoint}${sep}key=${encodeURIComponent(key)}`;
  const bodyJson = JSON.stringify(body);
  const timeout = AbortSignal.timeout(120000);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;

  // Google returns 503 "high demand" transiently, and it hits heavier requests
  // (long maxTokens + JSON) almost every time while short ones usually pass.
  // Measured: 2 of 4 identical calls succeeded during one window. Retrying a
  // capacity blip with a short backoff turns a hard failure into a success,
  // instead of surfacing 500/502 to the user for something self-healing.
  const MAX_ATTEMPTS = 3;
  let res = null;
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyJson,
        signal: sig,
      });
    } catch (err) {
      lastErr = err;
      if (attempt === MAX_ATTEMPTS) break;
      await new Promise((r) => setTimeout(r, 800 * attempt));
      continue;
    }
    // Only capacity/availability blips are worth retrying. A 400 (bad key, bad
    // schema) or 401 must fail immediately - retrying would just add latency.
    if (res.status !== 503 && res.status !== 429 && res.status !== 500) break;
    if (attempt === MAX_ATTEMPTS) break;
    lastErr = new Error(`Gemini ${res.status}`);
    await new Promise((r) => setTimeout(r, 1200 * attempt));
  }
  if (!res) throw lastErr || new Error('Gemini request failed.');
  if (!res.ok) {
    let detail = '';
    let errBody = null;
    try {
      errBody = await res.json();
      detail = errBody?.error?.message || '';
    } catch {}
    if (isGeminiQuotaError(res, errBody)) geminiTripped(detail);
    throw new Error(`Gemini ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const data = await res.json();
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .filter(Boolean)
    .join('\n');
  geminiRecovered();
  return text || '';
}

async function callOllama({ system, prompt, model, json, jsonSchema, temperature, maxTokens, signal, task, timeoutMs }) {
  // Task routing. An explicit `model` still wins; a task profile supplies the
  // sampling for the JOB. This is the single choke point every local
  // generation passes through, so routing here covers all callers.
  const profile = resolveModel(task, model);
  // A VRAM downgrade changes the quality of the answer, so it is announced
  // rather than silently swapped (rule 5: silent fallbacks must announce).
  if (profile.downgraded) {
    console.warn(`[llm] task=${profile.task} DOWNGRADED: ${profile.downgradeReason}`);
  }
  const modelName = profile.model;
  const temp = typeof temperature === 'number' ? temperature : profile.temperature;
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  if (prompt) messages.push({ role: 'user', content: prompt });

  // MEASURED 2026-11-30: an interactive Genie chat call sat on a queued/slow
  // local Ollama generation for >150s while /api/tags stayed healthy. The old
  // blanket 15-minute timeout meant the cloud fallback never got a chance.
  // Interactive callers now pass a bounded timeout; everything else keeps the
  // long budget for legitimate heavy local jobs.
  const budget = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 900000;
  const timeout = AbortSignal.timeout(budget);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;

  // FIXED 2026-10-10: `think` is a TOP-LEVEL Ollama parameter, not an option.
  // See modelRouter.ollamaOptions() for the measurement and why this silently
  // emptied every judge/JSON response.
  const think = ollamaThinking(profile);

  // 1. Prefer /api/chat with full context window and chat templating.
  // When an external `signal` is wired (client-disconnect cancellation) we
  // stream so that aborting actually stops the generation server-side —
  // a non-stream request keeps burning GPU even after the client hangs up.
  try {
    const chatPayload = {
      model: modelName,
      messages,
      stream: !!signal,
      ...(think === false ? { think: false } : {}),
      options: {
        temperature: temp,
        num_predict: maxTokens,
        // Per-task context, replacing the hardcoded 32768. Vision and cheap
        // jobs do not need 32K of KV cache on a 16GB card.
        ...ollamaOptions(profile),
      },
      // A supplied JSON SCHEMA is enforced by Ollama's grammar-constrained
      // decoder, so the model cannot emit an off-schema value - a guarantee
      // from the sampling layer, not a hope about model behaviour.
      ...(jsonSchema ? { format: jsonSchema } : json ? { format: 'json' } : {}),
    };
      const res = await fetch(`${CONFIG.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: ollamaHeaders(),
      body: JSON.stringify(chatPayload),
      signal: sig,
    });
    if (res.ok) {
      if (!signal || !res.body) {
        const data = await res.json();
        return data?.message?.content ?? data?.response ?? '';
      }
      // Streamed aggregation (Ollama sends per-token deltas in message.content).
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let content = '';
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line) continue;
            try {
              const j = JSON.parse(line);
              const resp = j?.message?.content;
              if (typeof resp === 'string' && resp) content += resp;
              if (j?.done) return content;
            } catch {}
          }
        }
      } finally {
        reader.releaseLock();
      }
      return content;
    }
  } catch (err) {
    // If the client disappeared, stop immediately — never fall back into
    // another 15-minute generation with nobody listening.
    if (signal && /abort/i.test(String(err?.name || ''))) throw err;
    // Otherwise (network/timeout error) proceed to fallback.
  }

  // 2. Fallback to /api/generate
  const payload = {
    model: modelName,
    prompt: system ? `${system}\n\nRequest:\n${prompt}` : prompt,
    stream: !!signal,
    ...(think === false ? { think: false } : {}),
    // FIXED 2026-12-01: `format` is a TOP-LEVEL Ollama /api/generate field, not
    // an option. It was inside `options`, where Ollama ignores it, so the
    // fallback silently returned unconstrained prose and broke strict-JSON
    // callers. The /api/chat path already sends it at top level.
    ...(jsonSchema ? { format: jsonSchema } : json ? { format: 'json' } : {}),
    options: {
      temperature,
      num_predict: maxTokens,
      num_ctx: profile.ctx || 32768,
    },
  };
    const res = await fetch(`${CONFIG.ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: ollamaHeaders(),
      body: JSON.stringify(payload),
      signal: sig,
  });
  if (!res.ok) { const detail = await res.json().catch(() => ({})); throw new Error(`Ollama returned HTTP ${res.status}: ${String(detail.error || 'request rejected').slice(0, 500)}`); }
  if (!signal) {
    const data = await res.json();
    return data.response ?? '';
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const j = JSON.parse(line);
          const resp = j?.response;
          if (typeof resp === 'string' && resp) content += resp;
          if (j?.done) return content;
        } catch {}
      }
    }
  } finally {
    reader.releaseLock();
  }
  return content;
}

async function* streamCallOpenAICompatible(endpoint, key, model, { system, prompt, temperature, maxTokens }, signal) {
  const body = {
    model,
    messages: openAIMessages({ system, prompt }),
    temperature,
    stream: true,
    max_tokens: maxTokens,
  };
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal: signal || AbortSignal.timeout(120000),
  });
  if (!res.ok || !res.body) throw new Error(`Cloud API ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        try {
          const j = JSON.parse(data);
          const delta = j?.choices?.[0]?.delta?.content;
          if (delta) yield delta;
        } catch {}
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function* streamCallGemini(endpoint, key, model, { system, prompt, json, noThinking, temperature, maxTokens }, signal) {
  const parts = [];
  if (system) parts.push({ text: system });
  parts.push({ text: prompt });
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      ...(json ? { responseMimeType: 'application/json' } : {}),
      ...(json || noThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };
  const sep = endpoint.includes('?') ? '&' : '?';
  const timeout = AbortSignal.timeout(120000);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await fetch(`${endpoint}${sep}key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: sig,
  });
  if (!res.ok || !res.body) {
    if (res && res.status === 429) geminiTripped('quota exceeded');
    throw new Error(`Gemini ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        try {
          const j = JSON.parse(data);
          const texts = (j?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').filter(Boolean);
          if (texts.length) yield texts.join('\n');
          if (j?.candidates?.[0]?.finishReason === 'STOP') geminiRecovered();
        } catch {}
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function* streamCallOllama({ system, prompt, model, temperature, maxTokens, task }, signal) {
    // FIXED 2026-10-05. This was `model || CONFIG.ollamaModel` - a flat pick straight
    // from env, bypassing resolveModel entirely, so the streaming path had no VRAM gate
    // and no task routing at all. It now resolves the same way the non-streaming path
    // does, and announces a VRAM downgrade for the same reason (rule 5).
    const profile = resolveModel(task, model);
    if (profile.downgraded) {
      console.warn(`[llm] task=${profile.task} DOWNGRADED (stream): ${profile.downgradeReason}`);
    }
    const modelName = profile.model;
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  if (prompt) messages.push({ role: 'user', content: prompt });

  // FIXED 2026-10-10: top-level `think`, same as the non-streaming path.
  const think = ollamaThinking(profile);

  let usedChat = false;
  try {
    const chatPayload = {
      model: modelName,
      messages,
      stream: true,
      ...(think === false ? { think: false } : {}),
      options: {
        temperature,
        num_predict: maxTokens,
        num_ctx: profile.ctx || 32768,
      },
    };
      const res = await fetch(`${CONFIG.ollamaUrl}/api/chat`, {
        method: 'POST',
        headers: ollamaHeaders(),
        body: JSON.stringify(chatPayload),
        signal: signal || AbortSignal.timeout(900000),
    });
    if (res.ok && res.body) {
      usedChat = true;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line) continue;
            try {
              const j = JSON.parse(line);
              const resp = j?.message?.content ?? j?.response;
              if (typeof resp === 'string' && resp) yield resp;
              if (j?.done) return;
            } catch {}
          }
        }
      } finally {
        reader.releaseLock();
      }
      return;
    }
  } catch (err) {
    if (usedChat) throw err;
  }

  // Fallback to /api/generate
  const payload = {
    model: modelName,
    prompt: system ? `${system}\n\nRequest:\n${prompt}` : prompt,
    stream: true,
    ...(think === false ? { think: false } : {}),
    options: {
      temperature,
      num_predict: maxTokens,
      num_ctx: profile.ctx || 32768,
    },
  };
    const res = await fetch(`${CONFIG.ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: ollamaHeaders(),
      body: JSON.stringify(payload),
      signal: signal || AbortSignal.timeout(900000),
  });
  if (!res.ok || !res.body) throw new Error(`Ollama returned HTTP ${res.status}.`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const j = JSON.parse(line);
          const resp = j?.response;
          if (typeof resp === 'string' && resp) yield resp;
          if (j?.done) return;
        } catch {}
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Streams a text completion from the configured provider.
 * Yields incremental text chunks. Throws on failure (with Ollama fallback).
 */
export async function* streamText({ system, prompt, model, json = false, noThinking = false, temperature = 0.8, maxTokens = 16000, signal, task, jsonSchema }) {
  const provider = (CONFIG.llmProvider || 'ollama').toLowerCase();
  const entries = buildChain(provider, {
    gemini: () => {
      const mdl = isOllamaTag(model) ? CONFIG.geminiModel : (model || CONFIG.geminiModel);
      const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + mdl + ':streamGenerateContent?alt=sse';
      return streamCallGemini(endpoint, CONFIG.geminiApiKey, mdl, { system, prompt, json, noThinking, temperature, maxTokens }, signal);
    },
    gateway: () => streamCallOpenAICompatible(CONFIG.aiGatewayUrl, CONFIG.aiGatewayKey, CONFIG.aiGatewayModel, { system, prompt, temperature, maxTokens }, signal),
    cloud: () => streamCallOpenAICompatible(CONFIG.cloudUrl, CONFIG.cloudApiKey, model || CONFIG.cloudModel, { system, prompt, temperature, maxTokens }, signal),
    // Same defect and same fix as generateText's ollama entry above - see the comment
  // there. The streaming path routed the same always-truthy explicit model, so a
  // streamed scout run bypassed the VRAM gate in exactly the same way.
  ollama: () => streamCallOllama({ system, prompt, model, temperature, maxTokens, task }, signal),
  });

  const failures = [];
  for (const entry of entries) {
    if (!entry.run) { failures.push(describeFailure({ ...entry, skip: true })); continue; }
    let yielded = 0;
    try {
      for await (const chunk of entry.run()) { yielded++; yield chunk; }
      if (yielded > 0) { announceProviderSwap(provider, entry.id, failures); return; }
      // An empty stream is a failure, not a success. Treating it as success is
      // how a broken provider ends up looking like a working one.
      failures.push(`${entry.id} returned an empty stream`);
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      failures.push(describeFailure(entry, err));
      // Bytes already went to the client - switching provider now would splice
      // two different answers together mid-stream. Stop and surface the fault.
      // Silently ending the stream would hand the client a truncated answer that
      // looks complete, so the truncation is announced even though it can't be
      // thrown (rule 5).
      if (yielded > 0) { console.warn(`[llm] TRUNCATED: provider '${entry.id}' failed after ${yielded} chunk(s) (${describeFailure(entry, err)}) - the client got an incomplete answer`); return; }
    }
  }
  throw new Error(`All LLM providers failed -> ${failures.join(' | ')}`);
}

export function llmProviderInfo() {
  const provider = (CONFIG.llmProvider || 'ollama').toLowerCase();
  const alternates = buildChain(provider, { gemini: null, gateway: null, cloud: null, ollama: null })
    .filter((e) => e.id !== (provider === 'ai-gateway' ? 'gateway' : provider))
    .map((e) => (e.reason ? { id: e.id, available: false, reason: e.reason } : { id: e.id, available: true }));
  const base = {
    provider,
    configured: providerReason(provider) === '',
    alternates,
  };
  if (provider === 'gemini') {
    return { ...base, model: CONFIG.geminiModel, label: 'Google Gemini (free tier)', breaker: geminiBreakerStatus() };
  }
  if (provider === 'openai' || provider === 'cloud') {
    return { ...base, provider: 'openai', model: CONFIG.cloudModel, label: 'Cloud API (OpenAI-compatible)' };
  }
  if (provider === 'ai-gateway' || provider === 'gateway') {
    return { ...base, provider: 'ai-gateway', model: CONFIG.aiGatewayModel, label: 'Vercel AI Gateway' };
  }
  return { ...base, model: CONFIG.ollamaModel, label: 'Local Ollama' };
}

// FIXED 2026-10-05 (rule 5: silent fallbacks must announce). The provider chain
// fell through to a backup in silence. GEMINI_API_KEY is configured and the free
// tier was returning HTTP 429, so scout and marketing runs were being served by
// the local fallback model while looking identical to a Gemini answer - a
// silent swap between providers changes the answer, so it is announced by name.
// Only fires on an actual swap: the preferred provider succeeding logs nothing.
function announceProviderSwap(preferred, winner, failures) {
  const p = preferred === 'ai-gateway' ? 'gateway' : preferred;
  if (!winner || winner === p) return;
  const why = failures.length ? failures.join(' | ') : 'no reason recorded';
  console.warn(`[llm] DOWNGRADED: provider '${p}' unusable (${why}) -> this answer came from '${winner}'. Different model, different quality - do not treat it as a ${p} result.`);
}

export async function generateText({ system, prompt, model, json = false, noThinking = false, temperature = 0.8, maxTokens = 16000, signal, task, jsonSchema, timeoutMs }) {
  const provider = (CONFIG.llmProvider || 'ollama').toLowerCase();
  const entries = buildChain(provider, {
    gemini: () => {
      const mdl = isOllamaTag(model) ? CONFIG.geminiModel : (model || CONFIG.geminiModel);
      const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + mdl + ':generateContent';
      return callGemini(endpoint, CONFIG.geminiApiKey, mdl, { system, prompt, json, noThinking, temperature, maxTokens, signal });
    },
    gateway: () => callOpenAICompatible(CONFIG.aiGatewayUrl, CONFIG.aiGatewayKey, CONFIG.aiGatewayModel, { system, prompt, json, temperature, maxTokens }),
    cloud: () => callOpenAICompatible(CONFIG.cloudUrl, CONFIG.cloudApiKey, model || CONFIG.cloudModel, { system, prompt, json, temperature, maxTokens }),
    // FIXED 2026-10-05. This passed `model || CONFIG.fallbackModel || CONFIG.ollamaModel`,
    // which is ALWAYS truthy - config.js gives both of those a non-empty code default
    // (qwen2.5:14b-instruct). resolveModel() treats any explicit model as a deliberate
    // choice and short-circuits, so the 16GB-VRAM gate, the qwen3.5:27b -> 9b DOWNGRADE
    // map and TASK_PROFILES routing were unreachable on EVERY real call path: with the
    // free-tier Gemini key returning 429, a research/ceo task that was configured for
    // qwen3.5:27b silently ran qwen2.5:7b-instruct (OLLAMA_FALLBACK_MODEL), the smallest
    // model in the library, and logged nothing. The router was display-only.
    // Now only a model the CALLER asked for counts as explicit; otherwise the task
    // profile + measured VRAM decide. Inside Docker nvidia-smi is absent, so free VRAM
    // is unknown and it fails closed to qwen3.5:9b WITH a logged reason (rule 6).
    ollama: () => callOllama({ system, prompt, model, json, temperature, maxTokens, signal, task, jsonSchema, timeoutMs }),
  });

  const failures = [];
  for (const entry of entries) {
    if (!entry.run) { failures.push(describeFailure({ ...entry, skip: true })); continue; }
    try {
      const out = await entry.run();
      if (out != null && String(out).trim() !== '') { announceProviderSwap(provider, entry.id, failures); return out; }
      failures.push(`${entry.id} returned empty output`);
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      failures.push(describeFailure(entry, err));
    }
  }
  throw new Error(`All LLM providers failed -> ${failures.join(' | ')}`);
}

/**
 * LOCAL-ONLY, GRAMMAR-CONSTRAINED JSON LANE.
 *
 * The structured CEO pipeline deliberately bypasses the provider chain: its
 * contract requires Ollama's `format: "json"` sampling guarantee, so a cloud
 * fallback with a different JSON implementation would quietly break that
 * promise. No fallbacks, no provider swaps. If Ollama is structurally
 * unreachable (e.g. loopback from a Vercel Function) this fails closed with the
 * reason instead of pretending another provider is equivalent.
 */
export async function generateOllamaJson({ system, prompt, model = null, temperature = 0.3, maxTokens = 3000, task = 'json', signal, timeoutMs = 300000 }) {
  const reason = ollamaStructuralBlock();
  if (reason) throw new Error(reason);
  return callOllama({ system, prompt, model, json: true, temperature, maxTokens, signal, task, timeoutMs });
}

