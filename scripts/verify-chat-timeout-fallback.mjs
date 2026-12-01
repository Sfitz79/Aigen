/**
 * REGRESSION GUARD - interactive Genie calls must not sit on a slow local model.
 *
 * MEASURED 2026-11-30: /api/tags answered in 310 ms but a direct Ollama
 * generation hung past 90 s, and the chat route only pushed its first status
 * event before giving up. The LLM router's blanket 15-minute budget meant the
 * cloud fallback never ran. `timeoutMs` now bounds interactive calls.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-chat-timeout-fallback.mjs
 */
import assert from 'node:assert/strict';

// Config is read at module import, so set the non-secret routing values first.
process.env.LLM_PROVIDER = 'ollama';
process.env.OLLAMA_URL = 'http://127.0.0.1:11434';
process.env.CLOUD_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
process.env.CLOUD_API_KEY = 'test-key-not-a-real-credential';
process.env.CLOUD_MODEL = 'test-model';

const realFetch = globalThis.fetch;
let ollamaCalls = 0;
let cloudCalls = 0;
const capturedSignals = [];

globalThis.fetch = async (url, opts = {}) => {
  const target = String(url);
  if (target.includes('11434')) {
    ollamaCalls++;
    capturedSignals.push(opts.signal);
    // Simulate a hanging local generation that eventually fails. The important
    // assertion is that the signal handed to fetch is bounded, checked below.
    await new Promise((resolve) => setTimeout(resolve, 20));
    throw new Error('simulated slow Ollama');
  }
  if (target.includes('groq')) {
    cloudCalls++;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'FALLBACK OK' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }
  return realFetch(url, opts);
};

const { generateText } = await import('../src/lib/llm.js');
const started = Date.now();
const out = await generateText({ system: 'Bounded timeout proof', prompt: 'hello', timeoutMs: 150 });
const elapsed = Date.now() - started;

assert.equal(out, 'FALLBACK OK');
assert.ok(ollamaCalls > 0, 'local Ollama must be attempted first');
assert.ok(cloudCalls > 0, 'cloud fallback must run after the local failure');
assert.ok(elapsed < 2000, `fallback took ${elapsed} ms; expected well under 2000`);
assert.ok(capturedSignals.every(Boolean), 'every Ollama fetch must carry an abort signal');

// Prove the signal is actually bounded to the caller's budget, not the old
// blanket 15-minute value. It must abort within one second of a 150 ms budget.
const aborted = await Promise.all(capturedSignals.map((sig) => new Promise((resolve) => {
  if (sig.aborted) return resolve(true);
  const timer = setTimeout(() => resolve(false), 1000);
  sig.addEventListener('abort', () => { clearTimeout(timer); resolve(true); }, { once: true });
})));
assert.ok(aborted.every(Boolean), 'Ollama fetch signals must abort inside the bounded budget');

console.log(JSON.stringify({ pass: true, elapsed, ollamaCalls, cloudCalls, signalsAborted: aborted.length }));
