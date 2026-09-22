import { CONFIG } from './config';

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
  return typeof model === 'string' && /[:\/\\]/.test(model);
}

function openAIMessages({ system, prompt }) {
  return [
    { role: 'system', content: system },
    { role: 'user', content: prompt },
  ];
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
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const err = await res.json();
      detail = err?.error?.message || err?.message || '';
    } catch {}
    throw new Error(`Cloud API ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? '';
}

async function callGemini(endpoint, key, model, { system, prompt, json, temperature, maxTokens }) {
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
      // cap the thinking budget at 0 for json requests.
      ...(json ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };
  const sep = endpoint.includes('?') ? '&' : '?';
  const res = await fetch(`${endpoint}${sep}key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const err = await res.json();
      detail = err?.error?.message || '';
    } catch {}
    throw new Error(`Gemini ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const data = await res.json();
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .filter(Boolean)
    .join('\n');
  return text || '';
}

async function callOllama({ system, prompt, model, json, temperature, maxTokens, signal }) {
  const modelName = model || CONFIG.ollamaModel;
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  if (prompt) messages.push({ role: 'user', content: prompt });

  const timeout = AbortSignal.timeout(900000);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;

  // 1. Prefer /api/chat with full context window and chat templating.
  // When an external `signal` is wired (client-disconnect cancellation) we
  // stream so that aborting actually stops the generation server-side —
  // a non-stream request keeps burning GPU even after the client hangs up.
  try {
    const chatPayload = {
      model: modelName,
      messages,
      stream: !!signal,
      options: {
        temperature,
        num_predict: maxTokens,
        num_ctx: 32768,
      },
      ...(json ? { format: 'json' } : {}),
    };
    const res = await fetch(`${CONFIG.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    options: {
      temperature,
      num_predict: maxTokens,
      num_ctx: 32768,
      ...(json ? { format: 'json' } : {}),
    },
  };
  const res = await fetch(`${CONFIG.ollamaUrl}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: sig,
  });
  if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}.`);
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

async function* streamCallGemini(endpoint, key, model, { system, prompt, temperature, maxTokens }, signal) {
  const parts = [];
  if (system) parts.push({ text: system });
  parts.push({ text: prompt });
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      ...(json ? { responseMimeType: 'application/json' } : {}),
      ...(json ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };
  const sep = endpoint.includes('?') ? '&' : '?';
  const res = await fetch(`${endpoint}${sep}key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal || AbortSignal.timeout(120000),
  });
  if (!res.ok || !res.body) throw new Error(`Gemini ${res.status}`);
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
        } catch {}
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function* streamCallOllama({ system, prompt, model, temperature, maxTokens }, signal) {
  const modelName = model || CONFIG.ollamaModel;
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  if (prompt) messages.push({ role: 'user', content: prompt });

  let usedChat = false;
  try {
    const chatPayload = {
      model: modelName,
      messages,
      stream: true,
      options: {
        temperature,
        num_predict: maxTokens,
        num_ctx: 32768,
      },
    };
    const res = await fetch(`${CONFIG.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    options: {
      temperature,
      num_predict: maxTokens,
      num_ctx: 32768,
    },
  };
  const res = await fetch(`${CONFIG.ollamaUrl}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
export async function* streamText({ system, prompt, model, temperature = 0.8, maxTokens = 16000, signal }) {
  const provider = (CONFIG.llmProvider || 'ollama').toLowerCase();
  const firstError = { error: null, provider };

  if (provider === 'gemini') {
    const key = CONFIG.geminiApiKey;
    if (key) {
      try {
        const mdl = isOllamaTag(model) ? CONFIG.geminiModel : (model || CONFIG.geminiModel);
        const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + mdl + ':streamGenerateContent?alt=sse';
        yield* streamCallGemini(endpoint, key, mdl, { system, prompt, temperature, maxTokens }, signal);
        return;
      } catch (err) {
        firstError.error = err.message;
      }
    } else {
      firstError.error = 'Gemini API key not configured (Settings).';
    }
  } else if (provider === 'openai' || provider === 'cloud') {
    if (CONFIG.cloudApiKey && CONFIG.cloudUrl) {
      try {
        yield* streamCallOpenAICompatible(CONFIG.cloudUrl, CONFIG.cloudApiKey, model || CONFIG.cloudModel, {
          system, prompt, temperature, maxTokens,
        }, signal);
        return;
      } catch (err) {
        firstError.error = err.message;
      }
    } else {
      firstError.error = 'Cloud API key/URL not configured (Settings).';
    }
  }

  try {
    yield* streamCallOllama({ system, prompt, model, temperature, maxTokens }, signal);
  } catch (err) {
    if (provider === 'ollama') throw err;
    throw new Error(`${firstError.provider} failed (${firstError.error}); Ollama fallback also failed: ${err.message}`);
  }
}

export function llmProviderInfo() {
  const provider = (CONFIG.llmProvider || 'ollama').toLowerCase();
  if (provider === 'gemini') {
    return {
      provider: 'gemini',
      configured: !!CONFIG.geminiApiKey,
      model: CONFIG.geminiModel,
      label: 'Google Gemini (free tier)',
    };
  }
  if (provider === 'openai' || provider === 'cloud') {
    return {
      provider: 'openai',
      configured: !!CONFIG.cloudApiKey && !!CONFIG.cloudUrl,
      model: CONFIG.cloudModel,
      label: 'Cloud API (OpenAI-compatible)',
    };
  }
  return { provider: 'ollama', configured: true, model: CONFIG.ollamaModel, label: 'Local Ollama' };
}

export async function generateText({ system, prompt, model, json = false, temperature = 0.8, maxTokens = 16000, signal }) {
  const provider = (CONFIG.llmProvider || 'ollama').toLowerCase();
  const firstError = { error: null, provider };

  if (provider === 'gemini') {
    const key = CONFIG.geminiApiKey;
    if (key) {
      try {
        const mdl = isOllamaTag(model) ? CONFIG.geminiModel : (model || CONFIG.geminiModel);
        const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + mdl + ':generateContent';
        return await callGemini(endpoint, key, mdl, { system, prompt, json, temperature, maxTokens });
      } catch (err) {
        firstError.error = err.message;
      }
    } else {
      firstError.error = 'Gemini API key not configured (Settings).';
    }
  } else if (provider === 'openai' || provider === 'cloud') {
    if (CONFIG.cloudApiKey && CONFIG.cloudUrl) {
      try {
        return await callOpenAICompatible(CONFIG.cloudUrl, CONFIG.cloudApiKey, model || CONFIG.cloudModel, {
          system, prompt, json, temperature, maxTokens,
        });
      } catch (err) {
        firstError.error = err.message;
      }
    } else {
      firstError.error = 'Cloud API key/URL not configured (Settings).';
    }
  }

  // Ollama (explicit provider or automatic fallback)
  try {
    return await callOllama({ system, prompt, model, json, temperature, maxTokens, signal });
  } catch (err) {
    if (provider === 'ollama') throw err;
    throw new Error(`${firstError.provider} failed (${firstError.error}); Ollama fallback also failed: ${err.message}`);
  }
}
