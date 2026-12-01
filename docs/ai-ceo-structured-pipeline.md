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

`POST /api/ai-ceo` also accepts `{ "dryRun": true, "decision": { ... } }` to run the schema/hard-stop gate without a model call or GPU work.

## Hard stops checked in code

- Live stock / price / clearance / FPS language adds a `[VERIFY_WITH_SIMON]` flag if the model omitted one.
- Visual prompts mentioning a previous build, customer build/photo or Trustpilot photo force `should_generate: false`.
- `asset_type: "none"` or `generate_visual: false` also suppress the ComfyUI queue.

## Config without a deploy

Overrides are merged over `DEFAULT_AI_CEO_CONFIG` from durable state key `ai-ceo-config`, then from `.local/ai-ceo-config.json`. Only shipped keys are accepted; a typo cannot silently add a field.

## Deployment note

Ollama must be reachable from wherever this runs. From a Vercel Function, `http://localhost:11434` is the Function itself, so the pipeline fails closed with a clear reason. Point `OLLAMA_URL` at the tunnel host and set `OLLAMA_TUNNEL_TOKEN` if the structured CEO lane is needed in production.
