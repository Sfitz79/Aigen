# Structured AI CEO pipeline

Wires the owner's three rules into Aigen without changing the Genie's live chat persona.

## The three rules, as implemented

1. **System message** — `buildSystemMessage()` in `src/lib/aiCeoPipeline.js` puts the shipped `system_prompt`, the full `business_profile` (tiers, inclusions, categories, reputation anchor), the runtime rules and the output contract into the Ollama `system` message.
2. **JSON enforcement** — `generateOllamaJson()` in `src/lib/llm.js` is a local-only lane. It calls `/api/chat` with `format: "json"` and never swaps provider. The `/api/generate` fallback also sends `format` at the top level (it was previously nested in `options`, where Ollama ignores it).
3. **Sequential GPU queue** — `runAiCeoDecision()` validates the JSON first, then calls `queueCeoVisual()`. ComfyUI is queued **only** when `comfyui_visual_task.should_generate === true`, and only after the Ollama promise has resolved. No parallel GPU work.

Draft-only is enforced in code as well as in the prompt: every result has `requires_simon_approval: true`, and this module cannot send, publish, change a price or place an order.

## Entry points

- `POST /api/ai-ceo` with `{ "feed": "...", "task_type": "lead_quote", "generate_visual": false }`
- `GET /api/ai-ceo` — safe status: model, hosts, runtime rules, last run. No secrets.
- `PUT /api/ai-ceo` with `{ "business_profile": { ... } }` (or `system_prompt`, `ollama_runtime_rules`, `output_schema`) to override shipped defaults in durable state.
- Genie tool: `ceo_structured_decision` — the CEO can call it on a feed and present the draft to Simon.
- Offline check: `npm run verify:ai-ceo`
- Live queue check: `node --experimental-loader ./scripts/ext-loader.mjs scripts/queue-ceo-visual-check.mjs`
  queues one real promo graphic (spends GPU time).

Measured 2026-12-01 on this box: `queueCeoVisual()` returned prompt id
`2bdefdd2-…`, ComfyUI rendered `aigen-image_00090_.png` at 1344×768 with
`RealVisXL_V5.0_fp16.safetensors`, status `success`. The call passes the `sd`
preset explicitly; passing `null` still produced the right sampler settings but
logged a checkpoint/preset mismatch warning on every run.

`POST /api/ai-ceo` also accepts `{ "dryRun": true, "decision": { ... } }` to run the schema/hard-stop gate without a model call or GPU work.

## Aspect ratio is only checked when an image is requested

First live run, 2026-12-01: a correct 1440p lead-quote draft asked for no visual
and the model emitted `comfyui_visual_task.aspect_ratio: "none"` — the only
honest value — and the gate rejected the whole decision for not being
`9:16 | 1:1 | 16:9`. Now the ratio is enum-checked only when
`should_generate === true`; otherwise it is normalised to `"none"`. A bad ratio
still fails when a visual *was* requested.

Measured after the fix: a real `qwen3.5:9b` run on a live-style WhatsApp enquiry
returned a valid draft — `lead_quote`, `tier_2_approval_gate`,
`check_supplier_cost`, three `[VERIFY_WITH_SIMON]` flags, `requires_simon_approval:
true`, no visual queued — in 9.4 s with zero schema errors (HTTP 200). A cold
model load takes ~105 s; either way the call is bounded by `timeout_ms`.

## Hard stops checked in code

- Live stock / price / clearance / FPS language adds a `[VERIFY_WITH_SIMON]` flag if the model omitted one.
- Visual prompts mentioning a previous build, customer build/photo or Trustpilot photo force `should_generate: false`.
- `asset_type: "none"` or `generate_visual: false` also suppress the ComfyUI queue.

## Config without a deploy

Overrides are merged over `DEFAULT_AI_CEO_CONFIG` from durable state key `ai-ceo-config`, then from `.local/ai-ceo-config.json`. Only shipped keys are accepted; a typo cannot silently add a field.

## Deployment note

Ollama must be reachable from wherever this runs. From a Vercel Function, `http://localhost:11434` is the Function itself, so the pipeline fails closed with a clear reason. Point `OLLAMA_URL` at the tunnel host and set `OLLAMA_TUNNEL_TOKEN` if the structured CEO lane is needed in production.
