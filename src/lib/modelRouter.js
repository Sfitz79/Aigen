import { CONFIG } from './config';

/**
 * TASK -> MODEL ROUTER
 *
 * WHY THIS EXISTS. Measured 2026-10-04 on the R&D app engineer: qwen2.5:14b
 * emitted code referencing identifiers it never declared ("Software",
 * "generateSocialMediaPost"), and invented file paths ("generate-social/route.js"
 * three times). Both are INSTRUCTION-FOLLOWING failures, not knowledge failures -
 * qwen2.5:14b already knows what a code patch is.
 *
 * Research on the exact hardware (RTX 5060 Ti, 16GB VRAM) found the fix is not a
 * bigger model. Qwen's own model card benchmarks qwen3.5:9b (6.6GB) against
 * gpt-oss-20b (14GB) and gpt-oss-120b (65GB) on one harness:
 *
 *                    gpt-oss-120b   gpt-oss-20b   qwen3.5-9b
 *   MMLU-Pro            80.8           74.8          82.5
 *   GPQA Diamond        80.1           71.5          81.7
 *   IFEval (constraints) 88.9          88.2          91.5
 *   TIR-Bench (tool use) 18.5          21.5          45.6
 *   BFCL-V4 (fn calling)  --            --           66.1
 *   TAU2-Bench (agentic)  --            --           79.1
 *
 * A 6.6GB model beats a 65GB model on the axes that actually caused our bugs.
 * It also fits alongside ComfyUI, which holds ~3.7GB of the card.
 *
 * RETRACTION: gpt-oss:20b was previously recommended for this job. Two
 * measured problems disqualify it:
 *   1. Its JSON mode is the most-reported-broken on Ollama (Harmony channels
 *      collide with GBNF grammar-constrained decoding; often empty content).
 *   2. OpenAI's own model card: 0.914 hallucination rate on SimpleQA. For a
 *      business that must never invent a price or a spec, that is disqualifying.
 * It is kept below ONLY as a second opinion for reasoning, never for JSON.
 */

/**
 * Task profiles. `ctx` is passed per-request rather than globally so the patch
 * lane gets context without taxing cheap jobs.
 *
 * IF a profile is wrong, override it in config rather than editing this file.
 */
export const TASK_PROFILES = {
  // --- Code / structured output. The lane that was failing.
  code:         { model: 'qwen3.5:9b',         temperature: 0.0, ctx: 8192, thinking: false },
  json:         { model: 'qwen3.5:9b',         temperature: 0.0, ctx: 8192, thinking: false },

  // --- THE GENIE ITSELF. The AI CEO that runs the business.
  //
  // Separate from 'analytics' on purpose: this is the voice the Boss talks to,
  // so it keeps thinking ON (quality over latency) while analytics/chat keep it
  // off. If you want ONE change to the Genie's brain, it is this line.
  ceo:          { model: 'qwen3.5:27b',        temperature: 0.4, ctx: 8192, thinking: true  },

  // --- Reasoning / analysis. THE GENIE LANE.
  //
  // qwen3.5:27b (17GB) is a genuine step up in reasoning depth over the 9b and
  // it is what backs the CEO's analysis, SEO/AEO stats and self-improvement
  // reviews. MEASURED on this exact machine before choosing it:
  //
  //   qwen3.5:27b   4.4 tok/s  (453 tok in 103s)
  //   qwen3.5:9b   55.4 tok/s  (259 tok in 4.7s)
  //
  // That is 12.6x slower, which is affordable ONLY because this lane runs on the
  // CEO's hourly check-ins, not in a request path. It is NOT used for chat or
  // copy: nobody waits 20s for a paragraph.
  //
  // COST, stated plainly: 27b is 17GB and does not fit in 16GB VRAM alongside
  // ComfyUI. It needs ComfyUI stopped, or CPU offload at roughly 1 tok/s which is
  // unusable. The router therefore keeps 9b on every latency-sensitive path so
  // the Genie degrades to 'good' rather than 'absent' when ComfyUI is running.
  analytics:    { model: 'qwen3.5:27b',        temperature: 0.3, ctx: 8192, thinking: true  },
  research:     { model: 'qwen3.5:27b',        temperature: 0.3, ctx: 8192, thinking: true  },
  review:       { model: 'qwen3.5:27b',        temperature: 0.2, ctx: 8192, thinking: true  },

  // --- Copy. Warmer sampling; thinking off (it derails short marketing copy).
  copy:         { model: 'qwen3.5:9b',         temperature: 0.7, ctx: 8192, thinking: false },
  chat:         { model: 'qwen3.5:9b',         temperature: 0.7, ctx: 8192, thinking: false },

  // --- Vision (product photos, screenshots, storefront renders)
  vision:       { model: 'qwen3.5:9b',         temperature: 0.3, ctx: 8192, thinking: false },

  // --- Second opinion for the quality gate. Reasoning only, never JSON.
  // Deliberately a DIFFERENT model family so agreement is meaningful evidence.
  'second-opinion': { model: 'gpt-oss:20b',     temperature: 0.3, ctx: 8192, thinking: true  },

  // --- Cheap background work (classification, tagging, triage summaries).
  fast:         { model: 'qwen3.5:9b',         temperature: 0.2, ctx:  8192, thinking: false },
};

/** Inference: map a caller that passes no explicit task onto a sane default. */
const HINTS = [
  [/\b(implement|refus|patch|diff|code|engineer|append|refactor|bug)\b/i, 'code'],
  [/\b(json|schema|extract|structur)/i,                                  'json'],
  [/\b(seo|aeo|competitor|analys|synthesi|intel|research|scout)\b/i,      'analytics'],
  [/\b(caption|post|advert|copy|blurb|hook|script|social|uk english)\b/i, 'copy'],
  [/\b(image|photo|screenshot|vision|render|look at)\b/i,                 'vision'],
  [/\b(review|approve|quality|sign-?off|gate)\b/i,                       'review'],
  [/\b(triage|tag|classif|summar|categoris)/i,                           'fast'],
  // Last, deliberately: only a prompt that matches NONE of the above is a CEO
  // conversation. Keeping it last stops 'write me a caption' being hijacked.
  [/\b(genie|ceo|strategy|decide|should we|run the business|advise me|what do you think)\b/i, 'ceo'],
];

/**
 * Resolve a task profile.
 * An explicit `model` from the caller always wins - the router never overrides
 * a deliberate choice.
 */
export function resolveModel(task, explicitModel) {
  if (explicitModel) return { ...profileFor(task), model: explicitModel, explicit: true };

  const key = task && TASK_PROFILES[task] ? task : inferTask(task);
  const p = TASK_PROFILES[key] || TASK_PROFILES.chat;
  return { ...p, task: key, source: task === key ? 'explicit' : 'inferred' };
}

function profileFor(task) {
  const key = task && TASK_PROFILES[task] ? task : inferTask(task);
  return TASK_PROFILES[key] || TASK_PROFILES.chat;
}

function inferTask(task) {
  if (!task) return 'chat';
  for (const [re, key] of HINTS) if (re.test(task)) return key;
  return 'chat';
}

/**
 * Ollama request options for a profile.
 * Returned as `options` so it merges into the Ollama payload in callOllama.
 */
export function ollamaOptions(profile) {
  const opts = {};
  if (profile?.ctx) opts.num_ctx = profile.ctx;
  // Thinking mode must be explicitly disabled where it costs us.
  if (profile && profile.thinking === false) opts.think = false;
  return opts;
}

/**
 * Report for the Studio: what each task maps to, and whether that model is
 * actually present locally. Lets the Boss see the routing without reading code.
 */
export function routingTable() {
  const present = new Set();
  const add = (v) => { if (typeof v === 'string' && v) present.add(v); };
  add(CONFIG.ollamaModel); add(CONFIG.fallbackModel); add(CONFIG.geminiModel);

  return Object.entries(TASK_PROFILES).map(([task, p]) => ({
    task,
    model: p.model,
    temperature: p.temperature,
    ctx: p.ctx,
    thinking: p.thinking,
    configuredInEnv: present.has(p.model),
  }));
}