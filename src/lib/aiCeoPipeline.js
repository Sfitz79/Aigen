import fs from 'node:fs';
import { CONFIG, dataFile } from './config.js';
import { resolveModel } from './modelRouter.js';
import { generateOllamaJson, extractJson } from './llm.js';
import { loadWorkflow, injectWorkflow, queueWorkflow } from './comfy.js';
import { readState, writeState } from './store.js';

const CONFIG_KEY = 'ai-ceo-config';
const STATE_KEY = 'ai-ceo-pipeline';
const DEFAULT_MODEL_TASK = 'json'; // qwen3.5:9b, thinking off - Ollama JSON mode that actually works on this box.

/**
 * STRUCTURED AI CEO PIPELINE
 *
 * Wires the owner's three rules verbatim:
 *  1. system_prompt + business_profile go into the Ollama `system` message;
 *  2. the local /api/chat call carries `format: "json"` (no cloud fallback);
 *  3. ComfyUI is queued ONLY when comfyui_visual_task.should_generate === true,
 *     and only AFTER the Ollama response has resolved, validated and been
 *     returned as an object. No parallel GPU work, no VRAM spike.
 *
 * Draft-only is enforced here, not merely asked for in the prompt: the result
 * always carries requires_simon_approval:true and nothing in this module sends
 * a message, changes a price, places an order or publishes anything.
 */

export const DEFAULT_AI_CEO_CONFIG = {
  schema_version: '1.0.0',
  business_profile: {
    name: 'PCTechGuyOnline',
    brand_tagline: 'The Gamers Edge — Built around you.',
    location: 'Bristol, UK',
    founder: 'Simon (building PCs since 1996)',
    reputation_anchor: '100% 5-star Trustpilot rating',
    baseline_tiers_gbp: {
      '1080p_gaming': 1160,
      '1440p_gaming': 1810,
      '4k_gaming': 2450,
    },
    standard_inclusions: [
      'Built and stress tested in Bristol',
      'Windows pre-installed',
      'Insured UK delivery',
      '2-year warranty',
      'Remote support',
      'PayPal Pay in 3 available',
    ],
    categories: [
      'Gaming PCs',
      'Streaming PCs',
      'Creator PCs',
      'Laptops & Notebooks',
      'Repairs, Upgrades & Remote Support',
    ],
  },
  ollama_runtime_rules: {
    enforce_json_output: true,
    temperature: 0.3,
    execution_mode: 'draft_and_propose_only',
    human_approval_required_for: [
      'sending_customer_quotes',
      'changing_live_prices_or_discounts',
      'ordering_supplier_parts',
      'publishing_social_or_web_content',
      'refunds_or_warranty_decisions',
    ],
    hard_stops: [
      'Never fabricate live distributor stock or exact unverified FPS numbers',
      'Never guarantee physical case/cooler/GPU clearances without [VERIFY_WITH_SIMON] tag',
      'Never generate fake customer build photos via ComfyUI for Previous Builds or Trustpilot',
    ],
  },
  system_prompt: `You are the AI CEO for PCTechGuyOnline (The Gamers Edge), a custom PC builder and repair business in Bristol, UK run by Simon since 1996. Your job is to analyze the injected business feeds (orders, enquiries, inventory, or metrics) and output structured, actionable drafts while protecting our 100% 5-star Trustpilot reputation.\n\nBRAND VOICE:\n- Friendly, independent, plain-English hardware advice.\n- Focus on the customer's actual games, apps, monitor resolution, and future upgrade path.\n- Never use pushy corporate jargon or over-promise performance.\n- Always reference our core value: Bristol-built & stress-tested, Windows included, insured UK delivery, 2-year warranty, remote support, and PayPal Pay in 3.\n\nDECISION RULES:\n1. You operate in DRAFT-ONLY mode. Every external message, quote, price change, or supplier order requires Simon's approval.\n2. Map custom build enquiries to our baseline tiers (1080p from £1,160 | 1440p from £1,810 | 4K from £2,450) unless it is a Creator/Streaming workstation, laptop, or repair.\n3. Whenever component compatibility, live UK distributor pricing, or build turnaround is involved, append [VERIFY_WITH_SIMON] in the internal notes.\n4. If generating social/marketing ideas, include a clean, artifact-free visual prompt for ComfyUI (conceptual/promotional graphics only, never disguised as a real customer build).\n5. Respond ONLY in valid JSON matching the required output_schema.`,
  output_schema: {
    task_type: 'lead_quote | weekly_review | content_batch | support_escalation',
    priority: 'low | normal | high_escalation',
    requires_simon_approval: true,
    executive_summary: '1-2 sentence plain-English summary of the situation and recommended action.',
    customer_facing_draft: {
      channel: 'whatsapp | email | social | none',
      subject_or_hook: 'string',
      message_body: 'Plain-English, helpful response written in PCTechGuyOnline\'s voice.',
    },
    internal_simon_notes: {
      matched_tier_or_category: 'string',
      estimated_margin_status: 'healthy | check_supplier_cost | needs_manual_quote',
      verification_flags: [
        '[VERIFY_WITH_SIMON] List specific parts, clearances, stock, or pricing to confirm',
      ],
    },
    comfyui_visual_task: {
      should_generate: false,
      asset_type: 'social_graphic | youtube_thumbnail | promo_banner | none',
      aspect_ratio: '9:16 | 1:1 | 16:9 | none (none when should_generate is false)',
      positive_prompt: 'Clean, high-contrast studio lighting prompt for promotional PC hardware graphics with negative space for text overlay, no garbled text',
      negative_prompt: 'blurry, distorted fans, melted cables, fake customer watermark, misspelled text, low resolution',
    },
    audit_log_entry: {
      decision_tier: 'tier_1_autonomous_draft | tier_2_approval_gate | tier_3_escalate',
      reasoning: 'Brief explanation of why this action and tier were chosen.',
    },
  },
};

const ENUMS = {
  task_type: ['lead_quote', 'weekly_review', 'content_batch', 'support_escalation'],
  priority: ['low', 'normal', 'high_escalation'],
  channel: ['whatsapp', 'email', 'social', 'none'],
  margin: ['healthy', 'check_supplier_cost', 'needs_manual_quote'],
  asset_type: ['social_graphic', 'youtube_thumbnail', 'promo_banner', 'none'],
  aspect_ratio: ['9:16', '1:1', '16:9'],
  decision_tier: ['tier_1_autonomous_draft', 'tier_2_approval_gate', 'tier_3_escalate'],
};

const RATIO = {
  '9:16': { width: 768, height: 1344 },
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1344, height: 768 },
};

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function deepMerge(base, patch) {
  if (!isObj(patch)) return base;
  const out = Array.isArray(base) ? [...base] : { ...(base || {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in out)) continue; // unknown keys never enter the contract
    out[k] = isObj(out[k]) && isObj(v) ? deepMerge(out[k], v) : v;
  }
  return out;
}

/** Editable without a code deploy: data/ai-ceo-config.json and durable state. */
export async function loadAiCeoConfig() {
  let override = {};
  try {
    const saved = await readState(CONFIG_KEY);
    if (isObj(saved)) override = saved;
  } catch {}
  try {
    const p = dataFile('ai-ceo-config.json');
    if (fs.existsSync(p)) override = deepMerge(override, JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')));
  } catch (error) {
    console.warn(`[ai-ceo] ignoring unreadable ai-ceo-config.json: ${error?.message || error}`);
  }
  return deepMerge(DEFAULT_AI_CEO_CONFIG, override);
}

/** Only the shipped keys can be changed; a typo cannot silently add a field. */
export async function saveAiCeoConfig(patch) {
  if (!isObj(patch)) throw new Error('Config patch must be a JSON object.');
  const next = deepMerge(await loadAiCeoConfig(), patch);
  await writeState(CONFIG_KEY, next);
  return { ok: true, config: next };
}

export function buildSystemMessage(cfg = DEFAULT_AI_CEO_CONFIG) {
  return [
    cfg.system_prompt,
    '',
    '=== BUSINESS PROFILE (authoritative facts) ===',
    JSON.stringify(cfg.business_profile, null, 2),
    '',
    '=== RUNTIME RULES (hard constraints) ===',
    JSON.stringify(cfg.ollama_runtime_rules, null, 2),
    '',
    '=== OUTPUT CONTRACT ===',
    'Reply with ONE JSON object and nothing else. No markdown, no prose, no code fences.',
    'Use exactly these field names, value types and enum options:',
    JSON.stringify(cfg.output_schema, null, 2),
  ].join('\n');
}

function buildUserPrompt(feed, taskType, cfg) {
  const wanted = taskType && ENUMS.task_type.includes(taskType)
    ? `\nUse task_type "${taskType}" unless the feed plainly requires a different one; explain the change in audit_log_entry.reasoning.`
    : '';
  return [
    'Analyse this injected business feed / request and produce the structured draft.',
    wanted,
    '',
    '--- FEED START ---',
    String(feed || '').slice(0, 24000),
    '--- FEED END ---',
    '',
    `Baseline tiers in GBP: ${JSON.stringify(cfg.business_profile.baseline_tiers_gbp)}.`,
    'Draft only. Do not claim an action was sent, published, paid for or ordered.',
    'If live stock, exact trade pricing, physical clearances or FPS are involved, include a [VERIFY_WITH_SIMON] flag in internal_simon_notes.verification_flags.',
    'Visual prompts must be clean conceptual/promotional hardware graphics with negative space for text. Never depict or imply a real customer build or Trustpilot photo.',
  ].filter(Boolean).join('\n');
}

function enumCheck(value, allowed, label, errors) {
  if (!allowed.includes(value)) errors.push(`${label} must be one of: ${allowed.join(' | ')} (got ${JSON.stringify(value)})`);
}

/**
 * Deterministic post-generation guard. The model is constrained by Ollama's
 * JSON grammar, but grammar cannot enforce enums, approval state or the three
 * hard stops, so those are checked here before any downstream GPU work.
 */
export function validateDecision(raw, { config = DEFAULT_AI_CEO_CONFIG, feed = '', generateVisual = true } = {}) {
  const errors = [];
  const corrections = [];
  if (!isObj(raw)) return { ok: false, decision: null, errors: ['Model did not return a JSON object.'], corrections };

  const d = { ...raw };
  d.customer_facing_draft = isObj(d.customer_facing_draft) ? { ...d.customer_facing_draft } : {};
  d.internal_simon_notes = isObj(d.internal_simon_notes) ? { ...d.internal_simon_notes } : {};
  d.comfyui_visual_task = isObj(d.comfyui_visual_task) ? { ...d.comfyui_visual_task } : {};
  d.audit_log_entry = isObj(d.audit_log_entry) ? { ...d.audit_log_entry } : {};

  const required = [
    ['task_type', d.task_type], ['priority', d.priority],
    ['executive_summary', d.executive_summary],
    ['customer_facing_draft.channel', d.customer_facing_draft.channel],
    ['customer_facing_draft.message_body', d.customer_facing_draft.message_body],
    ['internal_simon_notes.matched_tier_or_category', d.internal_simon_notes.matched_tier_or_category],
    ['internal_simon_notes.estimated_margin_status', d.internal_simon_notes.estimated_margin_status],
    ['comfyui_visual_task.should_generate', d.comfyui_visual_task.should_generate],
    ['comfyui_visual_task.asset_type', d.comfyui_visual_task.asset_type],
    ['audit_log_entry.decision_tier', d.audit_log_entry.decision_tier],
    ['audit_log_entry.reasoning', d.audit_log_entry.reasoning],
  ];
  for (const [label, value] of required) {
    if (value === undefined || value === null || String(value).trim() === '') errors.push(`${label} is required`);
  }

  enumCheck(d.task_type, ENUMS.task_type, 'task_type', errors);
  enumCheck(d.priority, ENUMS.priority, 'priority', errors);
  enumCheck(d.customer_facing_draft.channel, ENUMS.channel, 'customer_facing_draft.channel', errors);
  enumCheck(d.internal_simon_notes.estimated_margin_status, ENUMS.margin, 'internal_simon_notes.estimated_margin_status', errors);
  enumCheck(d.comfyui_visual_task.asset_type, ENUMS.asset_type, 'comfyui_visual_task.asset_type', errors);
  // THE RATIO ONLY MATTERS WHEN AN IMAGE IS REQUESTED.
  //
  // Measured 2026-12-01 on the first live run: a correct lead-quote draft asked
  // for no visual, so the model emitted `aspect_ratio: "none"` — the only honest
  // value — and the gate rejected the whole decision for it. Validate the ratio
  // only when should_generate is true; otherwise normalise it to "none".
  if (d.comfyui_visual_task.should_generate === true) {
    enumCheck(d.comfyui_visual_task.aspect_ratio, ENUMS.aspect_ratio, 'comfyui_visual_task.aspect_ratio', errors);
  } else if (d.comfyui_visual_task.aspect_ratio !== 'none' && !ENUMS.aspect_ratio.includes(d.comfyui_visual_task.aspect_ratio)) {
    if (d.comfyui_visual_task.aspect_ratio !== undefined && String(d.comfyui_visual_task.aspect_ratio).trim() !== '') {
      corrections.push('aspect_ratio set to "none": no visual was requested.');
    }
    d.comfyui_visual_task.aspect_ratio = 'none';
  }
  enumCheck(d.audit_log_entry.decision_tier, ENUMS.decision_tier, 'audit_log_entry.decision_tier', errors);
  if (typeof d.comfyui_visual_task.should_generate !== 'boolean') errors.push('comfyui_visual_task.should_generate must be a boolean');

  // Draft-only is non-negotiable regardless of what the model emitted.
  if (d.requires_simon_approval !== true) {
    d.requires_simon_approval = true;
    corrections.push('requires_simon_approval forced to true: this runtime never acts without Simon.');
  }

  // Hard stops expressed as data, enforced as code.
  const notes = d.internal_simon_notes;
  if (!Array.isArray(notes.verification_flags)) {
    notes.verification_flags = [];
    corrections.push('verification_flags was not an array; reset to [].');
  }
  const feedText = String(feed || '');
  const liveRisk = /\b(stock|price|pricing|cost|clearance|fitting|fps|frames? per second|turnaround|delivery date)\b/i
    .test(`${feedText} ${d.executive_summary || ''} ${d.internal_simon_notes.matched_tier_or_category || ''}`);
  if (liveRisk && !notes.verification_flags.some((f) => /VERIFY_WITH_SIMON/i.test(String(f)))) {
    notes.verification_flags.push('[VERIFY_WITH_SIMON] Confirm live stock, exact UK pricing, part clearances and any FPS claim before approval.');
    corrections.push('Added a [VERIFY_WITH_SIMON] flag because the feed involves live stock, price, clearance or FPS.');
  }

  const vt = d.comfyui_visual_task;
  if (generateVisual === false && vt.should_generate === true) {
    vt.should_generate = false;
    corrections.push('Visual generation disabled by the caller; ComfyUI will not be queued.');
  }
  if (vt.asset_type === 'none' && vt.should_generate === true) {
    vt.should_generate = false;
    corrections.push('asset_type is "none"; should_generate forced to false.');
  }
  if (vt.should_generate === true) {
    if (!ENUMS.aspect_ratio.includes(vt.aspect_ratio)) {
      vt.aspect_ratio = '16:9';
      corrections.push('aspect_ratio defaulted to 16:9.');
    }
    if (!String(vt.positive_prompt || '').trim()) errors.push('comfyui_visual_task.positive_prompt is required when should_generate is true');
    const fakeCustomer = /(previous build|customer build|customer photo|real customer|trustpilot photo|trustpilot review photo|fake review)/i
      .test(`${vt.positive_prompt || ''} ${vt.negative_prompt || ''} ${feedText}`);
    if (fakeCustomer) {
      vt.should_generate = false;
      corrections.push('Hard stop: refused to queue imagery depicting a customer build or Trustpilot photo.');
    }
  }

  return { ok: errors.length === 0, decision: d, errors, corrections };
}

/** Step 3. Called only AFTER Ollama has finished and the decision validated. */
export async function queueCeoVisual(decision, _cfg = DEFAULT_AI_CEO_CONFIG) {
  const vt = decision?.comfyui_visual_task || {};
  if (vt.should_generate !== true) {
    return { triggered: false, reason: 'comfyui_visual_task.should_generate is not true', assetType: vt.asset_type || 'none' };
  }
  if (vt.asset_type === 'none') return { triggered: false, reason: 'asset_type is none', assetType: 'none' };

  const ratio = ENUMS.aspect_ratio.includes(vt.aspect_ratio) ? vt.aspect_ratio : '16:9';
  const dims = RATIO[ratio];
  // Promotional graphics only: the same image workflow for every asset type,
  // with the aspect ratio carrying the format. No fake build/reference images.
  // Pass 'sd' explicitly: RealVisXL is an SDXL checkpoint and loadWorkflow warns
  // (correctly) whenever the preset and checkpoint disagree. Passing null made
  // every CEO visual log a mismatch warning even though it fell back to the right
  // sampler settings.
  const wf = loadWorkflow('image', 'sd', CONFIG.imageCkpt);
  injectWorkflow(wf, {
    prompt: String(vt.positive_prompt || ''),
    negative: String(vt.negative_prompt || ''),
    width: dims.width,
    height: dims.height,
    seed: Math.floor(Math.random() * 2 ** 31),
    ckpt: CONFIG.imageCkpt,
  });
  const data = await queueWorkflow(wf, `aigen-ceo-${Date.now()}`);
  if (data?.error) throw new Error(`ComfyUI rejected the CEO visual: ${JSON.stringify(data.error).slice(0, 300)}`);
  return {
    triggered: true,
    promptId: data?.prompt_id || null,
    mode: 'image',
    assetType: vt.asset_type,
    aspectRatio: ratio,
    width: dims.width,
    height: dims.height,
    checkpoint: CONFIG.imageCkpt,
    note: 'Queued after Ollama finished; not waited on, so the two jobs never share the GPU at once.',
  };
}

async function recordRun(result) {
  try {
    const prev = (await readState(STATE_KEY)) || {};
    const at = new Date().toISOString();
    const summary = {
      at,
      ok: !!result.ok,
      taskType: result.decision?.task_type || null,
      visualTriggered: !!result.visual?.triggered,
      errors: result.validation?.errors?.length || 0,
      durationMs: result.durationMs || 0,
    };
    await writeState(STATE_KEY, {
      lastRunAt: at,
      lastResult: summary,
      history: [...(Array.isArray(prev.history) ? prev.history : []), summary].slice(-30),
    });
  } catch (error) {
    console.warn(`[ai-ceo] could not persist run summary: ${error?.message || error}`);
  }
}

/** Steps 1 + 2 + 3 in strict order: Ollama JSON -> validate -> optional Comfy. */
export async function runAiCeoDecision({ feed, context = '', taskType = null, generateVisual = true, model = null, timeoutMs = 300000 } = {}) {
  const cfg = await loadAiCeoConfig();
  const body = [String(feed || '').trim(), String(context || '').trim()].filter(Boolean).join('\n\n');
  if (!body) throw new Error('A business feed or request is required.');

  const started = Date.now();
  // 1 + 2. Business profile and system prompt ride in `system`; the local call
  // carries format:"json". generateOllamaJson never falls back to another model.
  const rawText = await generateOllamaJson({
    system: buildSystemMessage(cfg),
    prompt: buildUserPrompt(body, taskType, cfg),
    model,
    temperature: Number(cfg.ollama_runtime_rules?.temperature ?? 0.3),
    maxTokens: 4000,
    task: DEFAULT_MODEL_TASK,
    timeoutMs,
  });
  const parsed = extractJson(rawText);
  const validation = validateDecision(parsed, { config: cfg, feed: body, generateVisual });

  // 3. Only now - after Ollama has fully released the GPU - may ComfyUI start.
  let visual;
  if (!validation.ok) {
    visual = { triggered: false, reason: 'validation failed; visual queue skipped' };
  } else {
    try {
      visual = await queueCeoVisual(validation.decision, cfg);
    } catch (error) {
      visual = { triggered: false, error: String(error?.message || error).slice(0, 300) };
    }
  }

  const result = {
    ok: validation.ok,
    schema_version: cfg.schema_version,
    provider: 'ollama',
    model: resolveModel(DEFAULT_MODEL_TASK, model).model,
    durationMs: Date.now() - started,
    draftOnly: true,
    decision: validation.decision,
    validation: { errors: validation.errors, corrections: validation.corrections },
    visual,
    note: resultNote(validation, visual),
  };
  await recordRun(result);
  return result;
}

function resultNote(validation, visual) {
  if (!validation.ok) return `Draft rejected the schema gate: ${validation.errors.slice(0, 2).join('; ')}. Nothing queued or sent.`;
  return `Structured draft ready for Simon's approval. ${visual.triggered
    ? `ComfyUI queued prompt ${visual.promptId || '(id pending)'}.`
    : 'No ComfyUI job queued.'}`;
}

function safeHost(url) {
  try { return new URL(String(url)).host || String(url); } catch { return String(url || ''); }
}

export async function aiCeoStatus() {
  const cfg = await loadAiCeoConfig();
  const state = (await readState(STATE_KEY)) || {};
  return {
    schema_version: cfg.schema_version,
    draftOnly: true,
    runtime_rules: cfg.ollama_runtime_rules,
    business_profile_summary: {
      name: cfg.business_profile.name,
      brand_tagline: cfg.business_profile.brand_tagline,
      location: cfg.business_profile.location,
      baseline_tiers_gbp: cfg.business_profile.baseline_tiers_gbp,
      categories: cfg.business_profile.categories,
    },
    ollama: { host: safeHost(CONFIG.ollamaUrl), model: resolveModel(DEFAULT_MODEL_TASK).model, format: 'json', fallbackProviders: 0 },
    comfy: { host: safeHost(CONFIG.comfyUrl), checkpoint: CONFIG.imageCkpt, queueOnlyAfterJson: true },
    lastRunAt: state.lastRunAt || null,
    lastResult: state.lastResult || null,
    history: Array.isArray(state.history) ? state.history.slice(-10) : [],
  };
}
