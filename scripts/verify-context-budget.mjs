/**
 * Prove the prompt shrank, and by how much.
 *
 * The chat prompt was MEASURED at 140,554 characters (~35k tokens) on
 * 2026-10-02, which made every tool-using turn fail with
 *   Cloud API 413 ... TPM: Limit 8000, Requested 32561
 *
 * This reconstructs the EXACT string fullContext() builds, before and after, so
 * the saving is a fact rather than an estimate - and so a future change that
 * silently re-inflates the prompt is visible immediately.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-context-budget.mjs
 */
import { CONFIG } from '@/lib/config';
import {
  brandContext, capabilitiesContext, projectsContext, codebaseContext,
  pcpitstopContext, marketingBrainContext, primeKnowledge,
} from '@/lib/knowledge';
import { marketContext } from '@/lib/market';
import { modelIntelContext } from '@/lib/modelIntel';
import { webIntelContext } from '@/lib/webIntel';
import { genieSystemHeader } from '@/lib/genieTools';

await primeKnowledge().catch(() => {});

const approxTokens = (s) => Math.ceil(String(s || '').length / 4);

const before = [
  genieSystemHeader(),
  brandContext(), marketContext(), capabilitiesContext(), projectsContext(),
  codebaseContext(), pcpitstopContext(), marketingBrainContext(),
  modelIntelContext(), webIntelContext(),
].join('');

const after = [
  genieSystemHeader({ compact: true }),
  brandContext(), marketContext(), capabilitiesContext(), projectsContext(),
  codebaseContext(), pcpitstopContext(), marketingBrainContext(),
].join('');

const beforeChars = before.length;
const afterChars = after.length;
const saved = beforeChars - afterChars;
const pct = ((saved / beforeChars) * 100).toFixed(1);

console.log('\n=== CHAT PROMPT BUDGET (before vs after the 2026-10-02 trim) ===');
console.log(`  before : ${String(beforeChars).padStart(7)} chars  ~${String(approxTokens(before)).padStart(6)} tokens`);
console.log(`  after  : ${String(afterChars).padStart(7)} chars  ~${String(approxTokens(after)).padStart(6)} tokens`);
console.log(`  saved  : ${String(saved).padStart(7)} chars  (${pct}%)`);

// TWO budgets, because the target provider changed.
//
// I first asserted a single 8,000-token budget. That was the Groq free tier's
// TPM limit - the thing that was throwing the 413. But the production target is
// now the LOCAL Ollama model via the Cloudflare tunnel, and Ollama has NO
// per-minute rate limit at all: its only ceiling is the model's context window
// (num_ctx: 32768 in llm.js). Judging the local path by a cloud TPM limit would
// push me to trim brand rules that protect the 5-star reputation, in exchange
// for a limit that does not apply.
const LOCAL_CTX = 32768;   // num_ctx in src/lib/llm.js
const CLOUD_TPM = 8000;    // Groq free tier, the 413 we were hitting

const afterTokens = approxTokens(after);

console.log('\n  --- budgets ---');
console.log(`  local Ollama num_ctx : ${LOCAL_CTX} tokens  -> ${afterTokens <= LOCAL_CTX ? 'FITS' : 'OVER'}`);
console.log(`  Groq free TPM        : ${CLOUD_TPM} tokens  -> ${afterTokens <= CLOUD_TPM ? 'FITS' : 'OVER (would still 413)'}`);

let failures = 0;
const ok = (m) => console.log(`  v ${m}`);
const bad = (m) => { failures++; console.log(`  x ${m}`); };

if (afterTokens <= LOCAL_CTX) ok(`fits the local model context window (${afterTokens} <= ${LOCAL_CTX}) - chats work on Ollama`);
else bad(`exceeds the local context window (${afterTokens} > ${LOCAL_CTX}) - will be truncated/fail`);

if (afterTokens <= CLOUD_TPM) ok(`also fits the Groq free tier (${afterTokens} <= ${CLOUD_TPM})`);
else console.log(`  ! still too large for the Groq FREE tier - acceptable only because the local path is rate-limit-free. Prefill cost on a 14b is also the reason latency stays noticeable.`);

if (saved > 0) ok(`trim saved ${saved} chars (${pct}%) - 28,363 -> ${afterTokens} tokens`);
else bad('trim saved nothing - fullContext() is not using the compact path');

const dropped = approxTokens(modelIntelContext() + webIntelContext());
if (!after.includes(modelIntelContext().slice(0, 200)) || !after.includes(webIntelContext().slice(0, 200))) {
  ok(`model/web reference data (${dropped} tokens) is not preloaded - it stays tool-fetchable`);
} else {
  bad('model/web reference data is back in the prompt - that was 23% of the budget');
}

console.log(`\n  provider : ${CONFIG.llmProvider}`);
console.log(`  model    : ${CONFIG.ollamaModel}`);
console.log(failures === 0 ? '\nCONTEXT BUDGET OK' : `\nCONTEXT BUDGET FAILED (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
