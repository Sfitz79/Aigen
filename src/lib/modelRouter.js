import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CONFIG } from './config.js';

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
// Minimum free VRAM (MiB) before the BIG reasoning model is considered unsafe.
// RE-MEASURED 2026-10-05 on this box (RTX 5060 Ti, 16311MiB total, ~14.8GB free
// with Windows + idle ComfyUI resident). The previous calibration was wrong twice
// over: it claimed ComfyUI leaves ~150-260MiB free (measured: 14762MiB free with
// ComfyUI running), and it used a flat 12000 threshold that green-lit qwen3.5:27b,
// a 16.2GB DENSE model that physically cannot fit in 14.7GB.
//
// MEASURED ladder, num_predict 32, temp 0, ctx 8192:
//   gpt-oss:20b          20.9B MoE MXFP4  13GB   58.76 tok/s   <- big model now
//   qwen3.6:latest       36.0B MoE Q4_K_M 22GB   35.04 tok/s
//   qwen3.5:9b            9.7B dense  Q4    6.1GB 53.53 tok/s
//   qwen2.5:14b-instruct       dense         8.4GB 34.56 tok/s
//   qwen3.5:27b          27.8B dense Q4   16.2GB  7.44 tok/s   <- dropped
//   qwen2.5:72b-instruct-q4_K_M 72B dense    44.2GB  FAILS
//
// The ladder is NOT monotonic in parameter count, which is the whole lesson:
// throughput here tracks quantisation and MoE sparsity, not size. MXFP4 moves far
// less memory per token than Q4_K_M, so 13GB beats 22GB by 1.7x.
//
// Why this floor is 6000 and not 13000: gpt-oss:20b is 13GB and only stays FULLY
// resident above ~13GB free, but when it spills it still measured ~35 tok/s, which
// is FASTER than downgrading to the 6.1GB 9b. So a spill is not a reason to step
// down - only a genuinely small card is, and 6000MiB is that line. Unknown VRAM
// still fails closed to 9b (rule 6: unknown must never mean permitted).
const BIG_MODEL_MIN_VRAM_MB = 6000;

// Fallback ladder: when the big model will not fit we degrade to 9b, which is
// good rather than absent. NEVER to a smaller/older model silently - the caller
// is told, so a downgrade is visible instead of a mystery. qwen3.5:27b is kept in
// the map so that if anything still asks for it, the answer is the fast model and
// not a 7 tok/s one.
const DOWNGRADE = { 'gpt-oss:20b': 'qwen3.5:9b', 'qwen3.6:latest': 'qwen3.5:9b', 'qwen3.5:27b': 'qwen3.5:9b' };


let _vramCache = { at: 0, mb: 0 };
const VRAM_TTL_MS = 15000;

/**
 * Free VRAM in MiB, or 0 if it cannot be determined.
 *
 * READS THE HOST BRIDGE TOO. Measured 2026-10-08: this runs inside the aigen_app
 * Linux container, which has no nvidia-smi and no /dev/nvidia*, so the direct call
 * always threw and this function returned 0 for every request. 0 is UNKNOWN - see
 * the comment at the bottom of this function - and unknown forced the router down
 * onto its conservative VRAM floor even though the host has a 16GB RTX 5060 Ti with
 * several GB free. The direct read is kept first: it is still correct when the
 * process really is on the GPU machine.
 */
export function freeVramMb() {
  const now = Date.now();
  if (now - _vramCache.at < VRAM_TTL_MS) return _vramCache.mb;
  try {
    const out = execFileSync('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits'], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
    });
    const mb = Number(String(out).trim().split(/\r?\n/)[0]);
    _vramCache = { at: now, mb: Number.isFinite(mb) ? mb : 0 };
  } catch {
    const viaBridge = readVramFromHostBridge();
    // No nvidia-smi, or it failed. 0 means UNKNOWN, and unknown must never be
    // read as "no room" - that would silently pin the Genie to the small model.
    //
    // A STALE bridge sample is deliberately NOT used. The whole point of reporting 0
    // is that it means "we do not know"; a ten-minute-old reading is not knowledge,
    // and pretending otherwise would reintroduce the exact silent-wrong-floor bug
    // this fallback exists to remove.
    _vramCache = { at: now, mb: viaBridge };
  }
  return _vramCache.mb;
}

// HOST_GPU_BRIDGE_PATH REPLACES the candidates rather than prepending to them, so
// pointing it at a specific file cannot silently fall through to the real one - see
// the identical note in systemProbe.js.
const HOST_GPU_BRIDGE_PATHS = process.env.HOST_GPU_BRIDGE_PATH
  ? [process.env.HOST_GPU_BRIDGE_PATH]
  : [
      '/app/.host-bridge/gpu.json',
      'C:/Users/simon/OneDrive/PCTECHGUY/aigen/.local/host-bridge/gpu.json',
    ];

/** Synchronous because this module uses execFileSync; the probe itself is async. */
function readVramFromHostBridge() {
  for (const path of HOST_GPU_BRIDGE_PATHS) {
    let doc;
    try {
      doc = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      continue;
    }
    if (!doc?.ok) continue;
    const ageMs = Date.now() - Number(doc.at || 0);
    const limitMs = Math.min(Number(doc.maxAgeSec || 0) * 1000 || 30000, 120000);
    if (!Number.isFinite(ageMs) || ageMs > limitMs || ageMs < -60000) continue;
    const mb = Number(doc.gpu?.memFreeMB);
    if (Number.isFinite(mb) && mb > 0) return mb;
  }
  return 0;
}

export const TASK_PROFILES = {
  // --- Code / structured output. The lane that was failing.
  //
  // ctx is 16384, NOT 8192, and that is measured, not guessed. The quality gate
  // feeds the judge the whole Brand Brain plus prior adverts: 24,579 chars =
  // 8,023 tokens measured via Ollama's prompt_eval_count. At ctx 8192 that fills
  // the window before the model writes anything - measured eval_count was
  // exactly 169 (8192 - 8023), the verdict JSON was cut mid-object, and the gate
  // fail-closed with "returned no usable result". The same call at ctx 12288 was
  // 3/3 valid. 16384 leaves real headroom above the clamped context.
  code:         { model: 'qwen3.5:9b',         temperature: 0.0, ctx: 16384, thinking: false },
  json:         { model: 'qwen3.5:9b',         temperature: 0.0, ctx: 16384, thinking: false },

  // --- THE GENIE ITSELF. The AI CEO that runs the business.
  //
  // Separate from 'analytics' on purpose: this is the voice the Boss talks to,
  // so it keeps thinking ON (quality over latency) while analytics/chat keep it
  // off. If you want ONE change to the Genie's brain, it is this line.
  //
  // CHANGED 2026-10-05 to gpt-oss:20b. Not a preference - a measurement. On the
  // RTX 5060 Ti (16311MiB) at the router's ctx=8192:
  //
  //   gpt-oss:20b        20.9B MoE, MXFP4, 13GB   58.76 tok/s  <- FASTEST of all
  //   qwen3.6:latest     36.0B MoE, Q4_K_M, 22GB  35.04 tok/s
  //   qwen3.5:9b          9.7B dense, 6.1GB        53.53 tok/s
  //   qwen3.5:27b        27.8B dense, 16.2GB       7.44 tok/s
  //
  // gpt-oss:20b is not the biggest model here, it is the best one for THIS card.
  // It is MoE (a slice of experts per token) AND MXFP4-quantised, and 4-bit float
  // moves far less memory per token than Q4_K_M - so a 13GB model outruns a 22GB
  // one by 1.7x, and it fits the 16GB card outright with no spill at all.
  ceo:          { model: 'gpt-oss:20b',        temperature: 0.4, ctx: 8192, thinking: true  },

  // --- Reasoning / analysis. THE GENIE LANE.
  //
  // gpt-oss:20b backs the CEO's analysis, SEO/AEO stats and self-improvement
  // reviews. MEASURED 2026-10-05 on this machine, num_predict 32, temp 0, ctx 8192:
  //
  //   gpt-oss:20b      58.76 tok/s  (load 21.4s, 200-word answer ~3s)
  //   qwen3.6:latest   35.04 tok/s  (load 28.4s)
  //   qwen3.5:9b       53.53 tok/s  (load  8.6s)
  //   qwen3.5:27b       7.44 tok/s
  //
  // The old pick (qwen3.5:27b) was DENSE at 7.44 tok/s - it was simultaneously
  // the slowest AND smaller than what replaced it, so "quality over latency" was
  // paying 8x for nothing. This lane is no longer the latency bottleneck.
  //
  // COST, stated plainly: 13GB of the 16GB card, so ComfyUI generating images at
  // the same time will push it into a partial spill and it will slow down (that is
  // what the VRAM gate below is for). qwen2.5:72b-q4 (44.2GB) is NOT viable here:
  // it dies asking for a 34.6GB pinned buffer, which cannot be backed by a
  // pagefile, so it needs that much REAL free RAM out of the 64GB.
  analytics:    { model: 'gpt-oss:20b',        temperature: 0.3, ctx: 8192, thinking: true  },
  research:     { model: 'gpt-oss:20b',        temperature: 0.3, ctx: 8192, thinking: true  },
  review:       { model: 'gpt-oss:20b',        temperature: 0.2, ctx: 16384, thinking: true  },

  // --- Copy. Warmer sampling; thinking off (it derails short marketing copy).
  copy:         { model: 'qwen3.5:9b',         temperature: 0.7, ctx: 8192, thinking: false },
  chat:         { model: 'qwen3.5:9b',         temperature: 0.7, ctx: 8192, thinking: false },

  // --- Vision (product photos, screenshots, storefront renders)
  vision:       { model: 'qwen3.5:9b',         temperature: 0.3, ctx: 8192, thinking: false },

  // --- Second opinion for the quality gate. Reasoning only, never JSON.
  // Deliberately a DIFFERENT model family so agreement is meaningful evidence.
  //
  // FIXED 2026-10-05. Two real defects here. It pointed at 'gpt-oss:20b', which
  // was NOT pulled on this machine - the lane could never have run, it would just
  // fail with "model not found" rather than produce an opinion. And gpt-oss:20b
  // is now the PRIMARY reasoning model, so using it as the second opinion would
  // grade the Genie's own homework.
  //
  // Now qwen3.6:latest: a genuinely different family (Qwen, not gptoss), BIGGER
  // (36.0B vs 20.9B), verified pulled, and measured 35.04 tok/s. Agreement
  // between a MXFP4 MoE and a Q4_K_M MoE from two different families is real
  // evidence; agreement between one model and itself is worth nothing.
  'second-opinion': { model: 'qwen3.6:latest', temperature: 0.3, ctx: 8192, thinking: true  },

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
  const out = { ...p, task: key, source: task === key ? 'explicit' : 'inferred' };

  // Degrade VISIBLY. ComfyUI sitting on the GPU leaves ~150-260MiB free, which
  // is measured, not assumed - so asking for a 17GB model then is a guaranteed
  // OOM at load time and a silent empty answer afterwards. Check first and step
  // down instead, recording WHY so the log shows a downgrade rather than a
  // mystery. Unknown VRAM (probe failed) is treated as "plenty", because
  // downgrading forever on a broken probe would be worse than trying.
  const floor = DOWNGRADE[out.model];
  if (floor) {
    const free = freeVramMb();
    // FAIL CLOSED, and this was measured the hard way. The app runs in Docker,
    // where nvidia-smi is NOT on PATH, so free VRAM is usually UNKNOWN (0). An
    // earlier version treated unknown as "plenty" - fail-OPEN - which asks for a
    // 17GB model it cannot load and returns an OOM plus an empty answer. Unknown
    // must never mean permitted (rule 6), so unknown uses the SAFE model: a good
    // answer beats no answer.
    //
    // Override for a known-good host: PCTG_ASSUME_VRAM_MB=14500 lets the Genie
    // use 27b without a working probe.
    const assumed = Number(process.env.PCTG_ASSUME_VRAM_MB || 0);
    const effective = free > 0 ? free : assumed;
    const known = effective > 0;
    if (!known || effective < BIG_MODEL_MIN_VRAM_MB) {
      return {
        ...out,
        model: floor,
        requestedModel: out.model,
        downgraded: true,
        vramUnknown: !known,
        downgradeReason: known
          ? `only ${effective}MiB free VRAM (need ${BIG_MODEL_MIN_VRAM_MB}MiB for ${out.model}) - using ${floor}`
          : `free VRAM unknown (no nvidia-smi in this runtime) - using ${floor} rather than risk an OOM`,
      };
    }
    out.freeVramMb = effective;
  }
  return out;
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
 *
 * FIXED 2026-10-10. `think` was being set INSIDE options, where Ollama ignores
 * it - `think` is a TOP-LEVEL request parameter. Measured on this box: with
 * options.think=false the model still emitted 596 chars of "thinking" and took
 * 3240ms; with top-level think:false it emitted 0 chars of thinking and took
 * 325ms (10x faster).
 *
 * WHY THAT BROKE PUBLISHING, not just speed. qwen3.5 is a thinking model, and
 * the thinking tokens come out of the SAME num_predict budget as the answer. On
 * a judge call with a tight budget the model spent the entire budget thinking
 * and returned content="" with done_reason="length". Empty output is treated as
 * a provider failure, so the local fallback looked broken, every provider was
 * exhausted, and the quality gate fail-closed with "the worker integrity test
 * could not run" - which is exactly what blocked the Boss from approving posts.
 *
 * This function therefore returns only real sampling options. The top-level
 * `think` flag is set by the caller (see ollamaThinking in llm.js).
 */
export function ollamaOptions(profile) {
  const opts = {};
  if (profile?.ctx) opts.num_ctx = profile.ctx;
  return opts;
}

/**
 * The TOP-LEVEL `think` flag for a profile, or undefined to leave Ollama's own
 * default alone. Kept next to ollamaOptions so the two cannot drift apart again.
 *
 * Only an explicit `thinking: false` disables it. `thinking: true` is left
 * undefined rather than sent as `think: true`, because some Ollama builds reject
 * the explicit flag on models that always think, and "not specified" already
 * means "on".
 */
export function ollamaThinking(profile) {
  if (profile && profile.thinking === false) return false;
  return undefined;
}

/**
 * Report for the Studio: what each task maps to, and whether that model is
 * actually present locally. Lets the Boss see the routing without reading code.
 */
export function routingTable() {
  const present = new Set();
  const add = (v) => { if (typeof v === 'string' && v) present.add(v); };
  add(CONFIG.ollamaModel); add(CONFIG.fallbackModel); add(CONFIG.geminiModel);
  const free = freeVramMb();

  // resolveModel() rather than the raw profile, so a live VRAM downgrade shows up
  // here as a downgrade instead of looking like a misconfiguration.
  return Object.entries(TASK_PROFILES).map(([task]) => {
    const r = resolveModel(task);
    return {
      task,
      label: TASK_LABELS[task] || task,
      model: r.model,
      requestedModel: r.requestedModel || r.model,
      downgraded: !!r.downgraded,
      downgradeReason: r.downgradeReason || '',
      temperature: r.temperature,
      ctx: r.ctx,
      thinking: r.thinking,
      configuredInEnv: present.has(r.model),
    };
  });
}

/** Human labels for the Studio routing table. */
export const TASK_LABELS = {
  ceo: 'The Genie (CEO)',
  analytics: 'Analysis + SEO stats',
  research: 'Research / scouting',
  review: 'Quality gate + self-review',
  code: 'Code + patches',
  json: 'Structured JSON',
  copy: 'Marketing copy',
  chat: 'Chat',
  vision: 'Vision',
  fast: 'Cheap background',
  'second-opinion': 'Second opinion',
};

