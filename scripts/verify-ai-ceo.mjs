#!/usr/bin/env node
/*
 * Offline verification for the structured AI CEO pipeline.
 *
 * No real Ollama, no real ComfyUI. A stubbed fetch proves that:
 *   - format:"json" is on the /api/chat payload;
 *   - system_prompt + business_profile are in the system message;
 *   - the ComfyUI gate refuses should_generate:false;
 *   - hard stops and [VERIFY_WITH_SIMON] are applied in code.
 */
import assert from 'node:assert/strict';

const pipeline = await import('../src/lib/aiCeoPipeline.js');
const llm = await import('../src/lib/llm.js');

const sample = {
  task_type: 'lead_quote',
  priority: 'normal',
  requires_simon_approval: true,
  executive_summary: 'Customer wants a 1080p gaming PC; draft a tier-based reply for Simon to approve.',
  customer_facing_draft: {
    channel: 'email',
    subject_or_hook: 'Your 1080p gaming build',
    message_body: 'Thanks for getting in touch — we can build around your games and monitor, stress tested in Bristol.',
  },
  internal_simon_notes: {
    matched_tier_or_category: '1080p_gaming',
    estimated_margin_status: 'check_supplier_cost',
    verification_flags: [],
  },
  comfyui_visual_task: {
    should_generate: false,
    asset_type: 'none',
    aspect_ratio: '16:9',
    positive_prompt: '',
    negative_prompt: '',
  },
  audit_log_entry: {
    decision_tier: 'tier_2_approval_gate',
    reasoning: 'Customer-facing quote always needs Simon.',
  },
};

const system = pipeline.buildSystemMessage(pipeline.DEFAULT_AI_CEO_CONFIG);
assert.match(system, /PCTechGuyOnline/);
assert.match(system, /baseline_tiers_gbp/);
assert.match(system, /VERIFY_WITH_SIMON/);
assert.match(system, /format|JSON object/);

const base = pipeline.validateDecision(structuredClone(sample), { feed: 'Please quote a 1080p build.' });
assert.equal(base.ok, true, JSON.stringify(base.errors));
assert.equal(base.decision.requires_simon_approval, true);
assert.equal(base.decision.comfyui_visual_task.should_generate, false);

const live = pipeline.validateDecision(structuredClone(sample), { feed: 'Is this in stock and what is the price today?' });
assert.ok(live.corrections.some((c) => /VERIFY_WITH_SIMON/.test(c)));
assert.ok(live.decision.internal_simon_notes.verification_flags.some((f) => /VERIFY_WITH_SIMON/.test(f)));

// First live run (2026-12-01): no visual requested, so the model emitted
// aspect_ratio "none" and the whole lead-quote draft was rejected for it.
const noVisual = structuredClone(sample);
noVisual.comfyui_visual_task = { should_generate: false, asset_type: 'none', aspect_ratio: 'none', positive_prompt: '', negative_prompt: '' };
const noVisualOut = pipeline.validateDecision(noVisual, { feed: 'Laptop repair enquiry.' });
assert.equal(noVisualOut.ok, true, JSON.stringify(noVisualOut.errors));
assert.equal(noVisualOut.decision.comfyui_visual_task.aspect_ratio, 'none');

// A bad ratio still fails when an image WAS requested.
const badRatio = structuredClone(sample);
badRatio.comfyui_visual_task = { should_generate: true, asset_type: 'promo_banner', aspect_ratio: '4:1', positive_prompt: 'clean promo banner of a gaming PC' };
const badRatioOut = pipeline.validateDecision(badRatio, { feed: 'Social post.' });
assert.ok(badRatioOut.errors.some((e) => /aspect_ratio/.test(e)), JSON.stringify(badRatioOut.errors));

const fake = structuredClone(sample);
fake.comfyui_visual_task = {
  ...fake.comfyui_visual_task,
  should_generate: true,
  asset_type: 'social_graphic',
  positive_prompt: 'Previous build from a Trustpilot customer, photoreal',
};
const blocked = pipeline.validateDecision(fake, { feed: 'Social post about our rating.' });
assert.equal(blocked.decision.comfyui_visual_task.should_generate, false);
assert.ok(blocked.corrections.some((c) => /Hard stop/i.test(c)));

const gated = await pipeline.queueCeoVisual(blocked.decision);
assert.equal(gated.triggered, false);
assert.match(gated.reason, /should_generate/);

// Stub both local services. Any call to ComfyUI would show up in `calls`.
const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  calls.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null });
  return { ok: true, json: async () => ({ message: { content: JSON.stringify(sample) } }) };
};
try {
  const text = await llm.generateOllamaJson({ system, prompt: 'Analyse this feed.' });
  assert.ok(text.includes('lead_quote'));
  const chat = calls.find((c) => /\/api\/chat$/.test(c.url));
  assert.ok(chat, 'expected an Ollama /api/chat call');
  assert.equal(chat.body.format, 'json');
  assert.equal(chat.body.messages[0].role, 'system');
  assert.match(chat.body.messages[0].content, /PCTechGuyOnline/);
  assert.match(chat.body.messages[0].content, /baseline_tiers_gbp/);

  const before = calls.length;
  const result = await pipeline.runAiCeoDecision({
    feed: 'Customer asked for a 1080p gaming PC. Is it in stock?',
    generateVisual: false,
  });
  assert.equal(result.ok, true, JSON.stringify(result.validation.errors));
  assert.equal(result.provider, 'ollama');
  assert.equal(result.visual.triggered, false);
  assert.ok(result.validation.corrections.some((c) => /VERIFY_WITH_SIMON/.test(c)));
  assert.equal(calls.length - before, 1, 'Ollama then nothing: ComfyUI must not run when should_generate is false');
  assert.ok(!calls.some((c) => /\/prompt$/.test(c.url)), 'no ComfyUI /prompt call expected');
} finally {
  globalThis.fetch = realFetch;
}

console.log(JSON.stringify({
  ok: true,
  checks: [
    'system_prompt + business_profile in Ollama system field',
    'format:"json" on /api/chat',
    'schema validation and draft-only approval gate',
    'VERIFY_WITH_SIMON injected for live stock/price feeds',
    'fake customer-build visual blocked',
    'ComfyUI skipped when should_generate is false and after Ollama',
  ],
}, null, 2));
