import { listAgentSkills, readAgentSkill } from './agentSkills.js';
import { wordpressRequest } from './wordpress.js';
import { performanceLookup } from './performanceKnowledge.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG, applyRuntimeSettings, getDomains, getPrimaryDomain, generatedDir, ensureDir, isCeoMode } from './config.js';
/**
 * WHAT OWNER MODE TELLS THE GENIE TO DO. This is the behaviour the onboarding screen
 * has always promised.
 *
 * "AI CEO mode" is described to the Boss as: "Let your Genie act as your chief
 * executive... It will prioritise missed tasks and next actions automatically." That
 * was a promise with no implementation - the mode was written to localStorage and read
 * nowhere (measured 2026-10-09). This directive is the implementation.
 *
 * CEO MODE  - rank the work. Lead every answer with the single highest-value next
 *             action, call out what has been missed or gone stale by how long, and say
 *             what is blocked and on whom. Propose the decision rather than waiting to
 *             be asked.
 * OWNER MODE - stay advisory. Report what is happening and wait for direction; do not
 *             push the Boss toward a decision.
 *
 * NEITHER MODE MAY WIDEN WHAT THE WORKFORCE CAN PUBLISH. That is enforced in
 * workforce.js, not here, and it is deliberately not parameterised by this flag.
 */
function ceoModeDirective(ceo) {
  if (ceo) {
    return `OWNER MODE = AI CEO (active). Act as the chief executive, not a reporting dashboard. Every response must:
- LEAD WITH THE SINGLE MOST VALUABLE NEXT ACTION, stated as a decision or a concrete action with an owner, then supporting detail.
- SURFACE WHAT HAS SLIPPED: any goal, follow-up, campaign or lane that is behind, and for how long. Name the number.
- FLAG WHAT IS BLOCKED and on whom, and say what you have already done about it.
- CLOSE WITH THE NEXT 3 MOVES, ranked, each with a measurable outcome. No filler.
A CEO is judged on results, not on narrating activity.`;
  }
  return `OWNER MODE = Owner (active). Stay hands-on and advisory: report status clearly and wait for the Boss's direction. Offer a recommended next action and then let him decide. Do not push him toward a decision, and do not self-authorise work that needs his call.`;
}

import { generateText, extractJson, llmProviderInfo, ollamaHeaders } from './llm.js';
import { readPublishedPosts } from './publishedStore.js';
import { loadWorkflow, injectWorkflow, queueWorkflow, getHistory, extractFiles } from './comfy.js';
import { synthText, ttsProvider, ttsVoice, kokoroReady } from './tts.js';
import { publishPost } from './publisher.js';
import { readSchedule, writeSchedule, primeSchedule, flushSchedule } from './schedule.js';
import { getSocialToken, socialAuthStatus } from './socialAuth.js';
import { fbSearchGroups, fbGroupFeed, fbMyGroups, messengerSend, whatsappSend } from './social.js';
import { createAdvertJob, runAdvertPipeline } from './advertJobs.js';
import { queueDraft, isAutoAuthorized, primeInbox, flushInbox } from './bossInbox.js';
import { leadsSummary, appendLead } from './leads.js';
import { createLead } from './crm.js';
import { readCompetitorItems } from './competitor.js';
import { readMarket } from './market.js';
import { readPrices } from './suppliers.js';
import { readRaw, readPcpitstop, readMarketingBrain, readManualBrain, readBrief } from './knowledge.js';
import { refreshCatalogueKnowledge } from './catalogueKnowledge.js';
import { listAgents, readAgent, writeAgent, deleteAgent } from './agents.js';
import { brandProofContext, proofMarketing, scoreBrandCompliance } from './brandProof.js';
import { getBrandScenario, scenarioContext, brandKitContext } from './brandKit.js';
import { hardenPcPrompt, PC_SIGNAL, TEXT_FREE_NEGATIVES, buildTrueToProductPrompt, lookupTrueProductTraits } from './advertVisual.js';
import { fetchCaseBuildReference, lookupPartImage } from './buildRef.js';
import { pcbPartRenderTraits } from './pcbPartsIntelScout.js';
import { productionContext, quickIntegrityCheck, gateProduction } from './qualityGate.js';
import { runProofing, readState } from './pcpitstop.js';
import { modelIntelContext, refreshModelIntel, searchModels, modelIntelStatus } from './modelIntel.js';
import { reviewApp } from './appReview.js';
import { researchTopic, webSearch, webIntelStatus } from './webIntel.js';
import { runRdScout, readRdScout } from './rdScout.js';
import { autoMaintain } from './genieSelf.js';
import { genieLessonsContext, primeGenieLessons, recordGenieLesson } from './genieLessons.js';
import { createGoal, updateGoal, goalSummary, workerSummary, workforceContext, readWorkers, logLedger, readLedger } from './workers.js';
import {
    orgChart, addDepartment, addMember, promoteMember,
    assignTask, setTaskStatus, reviewMember, LEVELS, readOrg,
    primeOrg, flushOrg,
  } from './orgHierarchy.js';

const OUT_DIR = generatedDir();
// Guarded: a bare mkdirSync at import threw on Vercel's read-only /var/task,
// which crashed the import chain for /api/workforce.
ensureDir(OUT_DIR);

const META_FILE = path.join(OUT_DIR, 'metadata.json');

function readMeta() {
  try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; }
}

function writeMeta(meta) {
  try { fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2)); } catch {}
}

function saveAssetMeta(filename, prompt, extra = {}) {
  const meta = readMeta();
  meta[filename] = { prompt: String(prompt || '').slice(0, 500), createdAt: Date.now(), ...extra };
  writeMeta(meta);
}

const PLATFORM_GUIDES = {
  facebook: 'Facebook feed. Lead with a strong visual hook, keep body under 80 words, finish with a clear CTA + link. Casual-enthusiast UK tone.',
  instagram: 'Instagram (Reels/Story/Feed). Punchy, visual-first, short hook, line breaks, 3-5 relevant hashtags, light CTA.',
  x: 'X (Twitter). Ultra-tight: hook in the first 15 words, ~120 characters for the main line, 1-3 short hashtags, sharp CTA.',
  youtube: 'YouTube. Hook in the first 5 seconds, plain terms, subscribe/link CTA, under 100 words.',
  tiktok: 'TikTok. Short, energetic, speak to the viewer, first line is the hook, 2-4 trending hashtags, playful UK tone.',
  google: 'Google Ads. Keyword-strong, clear offer + price + CTA, tight.',
  email: 'Email. Subject line plus body under 120 words, one clear CTA, minimal hype.',
  pinterest: 'Pinterest. Benefit-led captions with keywords and 3-5 hashtags.',
  website: 'Website / blog. Longer-form, SEO-friendly, structured, factual.',
};

/* ---------------- Low-level helpers ---------------- */

/**
 * ComfyUI liveness vs ComfyUI WORKABILITY - two different questions.
 *
 * MEASURED 2026-10-21: /system_stats is NOT a liveness probe. Its handler
 * (ComfyUI server.py) calls comfy.model_management.get_free_memory(d) against
 * the CUDA device, so a dead GPU context makes it 500 while ComfyUI is still
 * serving HTTP perfectly. Reporting that as "ComfyUI is not reachable" sends
 * the operator to restart a service that is already running, and hides the
 * real fault (a wedged CUDA context that will never clear on its own).
 *
 *   /queue        -> pure HTTP, never touches the GPU. "Is the service there?"
 *   /system_stats -> touches the GPU.                 "Can it actually render?"
 */
async function probeComfy() {
  const [alive, gpuOk] = await Promise.all([
    pingUrl(`${CONFIG.comfyUrl}/queue`, 5000),
    pingUrl(`${CONFIG.comfyUrl}/system_stats`, 5000),
  ]);
  return { alive, gpuOk };
}

function describeComfyProblem(probe, url) {
  if (!probe.alive && !probe.gpuOk) {
    return `ComfyUI is not reachable at ${url}. To generate: (1) Open your ComfyUI folder, (2) run run_nvidia_gpu.bat or start the ComfyUI server, (3) wait until you see "Starting server" in the console, (4) try again.`;
  }
  if (probe.alive && !probe.gpuOk) {
    return `ComfyUI IS running at ${url}, but its GPU context is broken (it answers /queue but /system_stats fails, which means the CUDA context died - typically a "CUDA error: unknown error" during a previous render). It will accept prompts and never finish them. Restart the ComfyUI process (it will pick the GPU context back up) and try again.`;
  }
  return `ComfyUI is not reachable at ${url}. To generate: (1) Open your ComfyUI folder, (2) run run_nvidia_gpu.bat or start the ComfyUI server, (3) wait until you see "Starting server" in the console, (4) try again.`;
}

function downloadComfyFile(file, destName) {
  const params = new URLSearchParams({
    filename: file.filename,
    subfolder: file.subfolder || '',
    type: file.type || 'output',
  });
  return fetch(`${CONFIG.comfyUrl}/view?${params}`, { signal: AbortSignal.timeout(120000) }).then(async (res) => {
    if (!res.ok) throw new Error(`ComfyUI file fetch failed (${res.status}) for ${file.filename}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024) throw new Error(`ComfyUI returned a suspiciously small file (${buf.length} bytes) for ${file.filename}. The generation may have failed.`);
    const dest = path.join(OUT_DIR, destName);
    fs.writeFileSync(dest, buf);
    return dest;
  });
}

async function waitForComfy(promptId, kind, timeoutMs) {
  const start = Date.now();
  let quiet = 0;
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 2500));
    let history;
    try {
      history = await getHistory(promptId);
    } catch {
      if (++quiet > 40) throw new Error('Lost connection to ComfyUI while generating.');
      continue;
    }
    quiet = 0;
    const entry = history?.[promptId];
    if (!entry) continue;
    const status = entry.status || {};
    if (status.status_str === 'error') {
      const msg = (status.messages || []).map((m) => m?.[1]?.message).filter(Boolean).join('; ');
      throw new Error(msg || `ComfyUI failed while generating ${kind}.`);
    }
    if (status.completed || status.status_str === 'success') {
      const files = extractFiles(entry).filter((f) => f.kind === kind);
      if (files.length) return files;
      throw new Error(`No ${kind} file was produced by ComfyUI.`);
    }
  }
  throw new Error(`Timed out after ${Math.round(timeoutMs / 60000)} min while ComfyUI generated the ${kind}.`);
}

async function genComfyInline({ mode, kind, prompt, preset = null, ckpt = null, size = null, length = null, steps = null, timeoutMs, negative, refImage = null, denoise = null }) {
  if (!prompt && !refImage) throw new Error('A prompt or reference image is required.');
  const comfy = await probeComfy();
  if (!comfy.gpuOk) throw new Error(describeComfyProblem(comfy, CONFIG.comfyUrl));
  const useRefine = !!(refImage && mode === 'image' && preset !== 'ref');
  const useIpa = !!(refImage && mode === 'image' && preset === 'ref');
  const resolvedCkpt = ckpt || (mode === 'video' ? CONFIG.videoCkpt : CONFIG.imageCkpt);
  const fluxDev = mode === 'image' && /flux[^\s]*dev|dev[^\s]*fp8/i.test(resolvedCkpt);
  const wf = loadWorkflow(useIpa ? 'image-ref-sdxl' : (useRefine ? 'image-refine' : mode), useIpa ? 'ref' : (useRefine ? 'sd' : preset), resolvedCkpt);
  if (wf && wf._note) throw new Error(wf._note);
  const [w, h] = String(size || '1024x1024').split('x').map(Number);
  // Realism + no-text gate for every Genie image/video (PC/tech prompts).
  const hardened = hardenForImageGen({ prompt: prompt || 'A photo of the supplied custom gaming PC build', kind, negative });
  const overrides = {
    prompt: hardened.prompt,
    negative: hardened.negative || (preset === 'flux' ? '' : 'blurry, low quality, low resolution, distorted, deformed, bad anatomy, watermark, jpeg artifacts'),
    seed: Math.floor(Math.random() * 2 ** 31),
    ckpt: resolvedCkpt,
    vae: CONFIG.videoVae,
  };
  if (useRefine) {
    // Local parts-DB product shots need uploading into ComfyUI's input dir
    // before the refine workflow can LoadImage them.
    if (String(refImage || '').startsWith('/parts-images/')) {
      const local = path.join(process.cwd(), 'public', String(refImage).replace(/^\/parts-images\//, 'parts-images/'));
      const cat = String(refImage).split('/')[2] || 'part';
      const slug = path.basename(local);
      const uploaded = await uploadToComfy(local, `${cat}-${Date.now()}.jpg`);
      if (!uploaded) throw new Error('Could not upload parts-DB image to ComfyUI.');
      refImage = uploaded;
      // Product shots carry the exact component; keep its geometry with a
      // gentle restyle rather than the heavier 0.65 used for web build photos.
      if (!Number.isFinite(Number(denoise)) || denoise <= 0 || denoise >= 1) denoise = 0.5;
    }
    overrides.ref_image = refImage;
    overrides.denoise = Number.isFinite(Number(denoise)) && denoise > 0 && denoise < 1 ? Number(denoise) : 0.65;
  }
  if (useIpa) {
    // Reference-guided (IPAdapter) render: the case/build reference image acts
    // as a visual prompt so the model inherits the REAL product design instead
    // of inventing a tower from a part name. Ref image must be loadable by
    // ComfyUI's LoadImage node (upload anything outside its input dir).
    if (String(refImage || '').startsWith('/parts-images/')) {
      const local = path.join(process.cwd(), 'public', String(refImage).replace(/^\/parts-images\//, 'parts-images/'));
      const cat = String(refImage).split('/')[2] || 'part';
      const uploaded = await uploadToComfy(local, `${cat}-${Date.now()}.jpg`);
      if (!uploaded) throw new Error('Could not upload parts-DB reference image to ComfyUI.');
      refImage = uploaded;
    }
    overrides.refImage = refImage;
    overrides.ipWeight = 0.85;
    // SDXL photographic checkpoint is the reference-render workhorse. The
    // IPAdapterPlus SDXL adapter cannot run on a FLUX checkpoint, so force an
    // SDXL model regardless of what checkpoint the caller asked for.
    overrides.ckpt = /sdxl|realvis|juggernaut|xl/i.test(ckpt || '') ? ckpt : (CONFIG.imageCkpt && /sdxl|realvis|juggernaut|xl/i.test(CONFIG.imageCkpt) ? CONFIG.imageCkpt : 'RealVisXL_V5.0_fp16.safetensors');
  }
  if (mode === 'image' && preset === 'flux') {
    overrides.cfg = 1.0;
    overrides.steps = overrides.steps || (fluxDev ? 24 : 4);
    if (fluxDev) overrides.guidance = 3.5;
  }
  if (mode === 'image' && preset === 'sd') {
    overrides.cfg = 7.0;
    overrides.steps = overrides.steps || 28;
  }
  if (mode === 'video') overrides.cfg = 5.0;
  if (w && h) {
    overrides.width = w;
    overrides.height = h;
  }
  if (length) overrides.length = Number(length);
  if (steps) overrides.steps = Number(steps);
  injectWorkflow(wf, overrides);
  const data = await queueWorkflow(wf, 'aigen-genie-' + crypto.randomBytes(4).toString('hex'));
  if (data.error) throw new Error('ComfyUI rejected the workflow: ' + JSON.stringify(data.error).slice(0, 300));
  const files = await waitForComfy(data.prompt_id, kind, timeoutMs);
  const f = files[0];
  const ext = String(f.filename).split('.').pop().toLowerCase();
  const dest = await downloadComfyFile(f, `genie-${Date.now()}.${ext}`);
  const filename = path.basename(dest);
  saveAssetMeta(filename, prompt, { mode, kind, preset, size: size || '1024x1024', ref: refImage || null });
  return { url: `/generated/${filename}`, ext, kind };
}

async function pingUrl(url, timeoutMs = 4000, headers = undefined) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // FIXED 2026-10-02: accepts headers. The Ollama health probes pointed at
    // `${CONFIG.ollamaUrl}/api/tags` with NO auth, so once OLLAMA_URL moved to the
    // Cloudflare tunnel the proxy answered 401 and every capability report
    // claimed the LLM was unreachable - the exact opposite of the truth.
    // A health check that cannot authenticate reports a false negative, and a
    // false negative is how a working system gets "fixed" into a broken one.
    const res = await fetch(url, { signal: ctrl.signal, ...(headers ? { headers } : {}) });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/** Auth-aware ping for Ollama: sends the tunnel bearer token when one applies. */
async function pingOllama(timeoutMs = 6000) {
  return pingUrl(`${CONFIG.ollamaUrl}/api/tags`, timeoutMs, ollamaHeaders());
}

/**
 * Upload a local image file into ComfyUI's input dir so a refine/LoadImage
 * workflow node can use it. Returns the uploaded filename or null on failure.
 */
async function uploadToComfy(localPath, filename) {
  try {
    if (!fs.existsSync(localPath)) return null;
    const form = new FormData();
    const body = fs.readFileSync(localPath);
    form.append('image', new Blob([body.buffer], { type: 'image/jpeg' }), filename);
    form.append('overwrite', 'true');
    const res = await fetch(`${CONFIG.comfyUrl}/api/upload/image`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return null;
    const meta = await res.json();
    return meta.name || filename;
  } catch {
    return null;
  }
}

/**
 * Clean up model-generated prompt strings before they reach the image model.
 * Handles: JSON-wrapped prompts (`{"prompt": "..."}`), `[object Object]`
 * garbage, empty/whitespace and runaway length.
 */
export function cleanPromptFromModel(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === 'object') {
      s = String(parsed.prompt || parsed.text || parsed.caption || '').trim();
    }
  } catch {}
  // Strip [object Object] garbage (object-typed values joined into a string).
  s = s.replace(/\[object\s+Object\]/g, ' ').replace(/\s{2,}/g, ' ').trim();
  // Cap at a sane FLUX prompt length.
  if (s.length > 900) s = s.slice(0, 900).trim();
  return s;
}

/**
 * Single choke-point used by every Genie ComfyUI generation call: hardens
 * PC/tech prompts for photo-realism, kills visible-text/branding, and merges
 * the realism negative with any caller-provided negative.
 */
function hardenForImageGen({ prompt, kind = 'image', negative = '' }) {
  const cleaned = cleanPromptFromModel(prompt);
  if (!PC_SIGNAL.test(cleaned)) {
    return { prompt: cleaned, negative: [negative, TEXT_FREE_NEGATIVES].filter(Boolean).join(', ') };
  }
  const hard = hardenPcPrompt(cleaned, { type: kind === 'video' ? 'video' : 'photo' });
  return { prompt: hard.prompt, negative: [negative, hard.negative, TEXT_FREE_NEGATIVES].filter(Boolean).join(', ') };
}

async function llmWrite(system, prompt, json = false) {
  const out = await generateText({ system, prompt, temperature: 0.8, json });
  return String(out || '').trim();
}

function resolveStartDate(startAt, start) {
  const now = Date.now();
  if (startAt) {
    const d = new Date(startAt);
    if (!Number.isNaN(d.getTime()) && d.getTime() > now) return d;
  }
  const text = String(start || '').toLowerCase().trim();
  const rel = text.match(/^in\s+(\d+)\s*(minute|minutes|hour|hours|day|days)$/);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2];
    const ms = unit.startsWith('minute') ? n * 60000 : unit.startsWith('hour') ? n * 3600000 : n * 86400000;
    return new Date(now + ms);
  }
  const tomorrow = text.includes('tomorrow');
  const time = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  const base = tomorrow ? new Date(now + 86400000) : new Date();
  if (time) {
    let h = Number(time[1]);
    const min = Number(time[2] || 0);
    const ampm = time[3];
    if (ampm) {
      if (ampm === 'pm' && h < 12) h += 12;
      if (ampm === 'am' && h === 12) h = 0;
    }
    base.setHours(h, min, 0, 0);
    if (base.getTime() <= now) base.setDate(base.getDate() + 1);
  } else {
    base.setHours(9, 0, 0, 0);
    if (base.getTime() <= now) base.setDate(base.getDate() + 1);
  }
  return base;
}

function formatWhen(iso) {
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function trendsLine(mkt) {
  return (mkt?.brief?.trends || [])
    .map((v) => (v && typeof v === 'object' ? String(v.title || v.keyword || v.query || v.name || '') : String(v)))
    .map((s) => s.replace(/\[object\s+Object\]/g, ' ').replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean)
    .join('; ');
}

const NO_SPEC_HALLUCINATION = `You MUST NOT write any £ price amount, percentage discount, or specific GPU/SKU model unless the user explicitly supplied that exact figure. Where a price or model is needed but not supplied, write the placeholder in parentheses, e.g. (insert starting price) or (insert GPU model). Never use a year in the past.`;

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ---------------- File access / URL reading tools ---------------- */

const READABLE_TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.html', '.htm', '.csv', '.xml', '.json', '.log', '.js', '.ts', '.jsx', '.tsx', '.css', '.py', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.pub']);
const SKIP_FS_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'out', '.vercel', '.idea', '.vscode', 'coverage', '__pycache__', '.venv', 'venv', '.turbo', '.cache', 'cache', 'vendor', 'generated', 'win-unpacked']);
const PROJECT_ROOT = process.cwd();

async function openUrl({ url, title = '', maxChars = 4000 }) {
  if (!url || !String(url).trim()) throw new Error('A URL is required.');
  const target = String(url).trim();
  const normalized = /^https?:\/\//i.test(target) ? target : `https://${target}`;
  try {
    const res = await fetch(normalized, {
      signal: AbortSignal.timeout(20000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; aigen-brain/1.0)', accept: 'text/html,application/xhtml+xml,text/plain,application/json' },
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${normalized}`);
    const contentType = res.headers.get('content-type') || '';
    let content;
    if (contentType.includes('application/json')) {
      content = (await res.text()).slice(0, maxChars);
    } else if (contentType.includes('text/html') || contentType.includes('xhtml')) {
      const html = await res.text();
      content = stripHtml(html).slice(0, maxChars);
    } else if (contentType.startsWith('text/')) {
      content = (await res.text()).slice(0, maxChars);
    } else {
      const buf = Buffer.from(await res.arrayBuffer());
      const sizeKb = Math.round(buf.length / 1024);
      content = `[Binary content (${contentType || 'unknown'}, ${sizeKb} KB). Tell the user this URL points to a file — it cannot be read as text.]`;
    }
    if (content && content.trim().length < 30) {
      content = `[The page at ${normalized} returned very little readable text (${content.length} chars). It may be a JavaScript-rendered page. Here is what could be extracted: ${content}]`;
    }
    return {
      text: `Read URL: ${normalized}\nTitle: ${title || normalized}\nContent (first ${content.length} chars):\n${content}`,
      url: normalized,
      content,
      title: title || normalized,
    };
  } catch (err) {
    return { text: `Failed to read ${normalized}: ${String(err?.message || err)}`, error: String(err?.message || err) };
  }
}

async function webSearchTool({ query, maxResults = 10 } = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('A search query is required.');
  const results = await webSearch(q, { maxResults: Number(maxResults) || 10 });
  return {
    ok: true,
    query: q,
    count: results.length,
    results: results.slice(0, 10),
    text: `Web search for "${q}" returned ${results.length} result(s):\n${results.slice(0, 8).map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`).join('\n\n')}`,
  };
}

async function rdScoutTool({ agenda = null } = {}) {
  const result = await runRdScout({ agenda });
  const st = readRdScout();
  // FIXED 2026-10-04. This returned `ok: true` unconditionally, so a scout run
  // that reported status:'error' (unparseable model JSON, failed research, or a
  // run that could not be saved) was handed back to the agent/chat layer as a
  // success - the exact silent-degradation pattern the state-file work exists to
  // eliminate. It also read `result.findingsCount`, which runRdScout has never
  // set (it sets `generated`), so the summary sentence always said "Found
  // undefined new actionable finding(s)".
  const ok = result?.status !== 'error';
  const total = st.findings?.length || 0;
  const parts = [`R&D scout ran for ${result.agenda}: ${result.generated} new finding(s), ${total} in the R&D catalogue.`];
  if (!ok) parts.push(`FAILED: ${result.researchError || result.persistError || (result.parseFailed ? 'the model did not return parseable JSON' : 'see note')}.`);
  parts.push(result.note || '');
  return {
    ok,
    ...result,
    totalFindings: total,
    text: parts.join(' '),
  };
}

async function implementRdScoutTool({ id, guidance } = {}) {
  const { implementFinding } = await import('./rdScout');
  const res = await implementFinding(id, { guidance });
  return {
    ok: res.ok,
    ...res,
    text: res.message || `R&D finding implementation completed.`,
  };
}

async function selfImproveTool({ force = true } = {}) {
  // The Boss asking the Genie to self-improve IS the consent: he typed it.
  // Every unattended caller passes applyChanges:false, so this is the only path
  // that can write source.
  const result = await autoMaintain({ force, applyChanges: true });
  return {
    ok: true,
    ...result,
    text: `Self-improvement cycle completed: Model Intel: ${result.modelIntel?.ran ? 'updated' : result.modelIntel?.skipped}, Web Research: ${result.research?.ran ? `researched ${result.research.topic}` : result.research?.skipped}, App Review: ${result.review?.ran ? `found ${result.review.suggested} suggestions` : result.review?.skipped}.`,
  };
}

async function listFiles({ path: dirPath = 'marketing', depth = 2, maxEntries = 50 }) {
  const base = path.resolve(PROJECT_ROOT, String(dirPath || '').trim() || '.');
  if (!fs.existsSync(base)) {
    return { text: `Path "${dirPath}" does not exist in the project.`, error: 'Path not found' };
  }
  const entries = [];
  const visited = new Set();
  const maxDepth = Math.max(1, Math.min(Number(depth) || 2, 5));
  const walk = (dir, d) => {
    if (d > maxDepth || visited.has(dir) || entries.length >= maxEntries) return;
    visited.add(dir);
    let kids = [];
    try { kids = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const k of kids) {
      if (entries.length >= maxEntries) break;
      if (SKIP_FS_DIRS.has(k.name)) continue;
      const full = path.join(dir, k.name);
      const rel = path.relative(PROJECT_ROOT, full).replace(/\\/g, '/');
      if (k.isDirectory()) {
        entries.push({ type: 'dir', path: rel });
        walk(full, d + 1);
      } else if (k.isFile()) {
        let size = 0;
        try { size = fs.statSync(full).size; } catch {}
        entries.push({ type: 'file', path: rel, size, readable: READABLE_TEXT_EXT.has(path.extname(k.name).toLowerCase()) });
      }
    }
  };
  walk(base, 0);
  const dirs = entries.filter((e) => e.type === 'dir');
  const files = entries.filter((e) => e.type === 'file');
  return {
    text: `Directory listing of ${String(dirPath || '') || '.'} (project-relative): ${dirs.length} folders, ${files.length} files. Use open_file to read any file.\n\nFOLDERS:\n${dirs.map((d) => d.path).join('\n')}\n\nFILES:\n${files.map((f) => `${f.path}${f.readable ? ' [readable]' : ' [binary]'}`).join('\n')}`,
    path: String(dirPath || '') || '.',
    dirs: dirs.map((d) => d.path),
    files: files.map((f) => f.path),
  };
}

async function openFile({ path: filePath, maxChars = 6000 }) {
  if (!filePath || !String(filePath).trim()) throw new Error('A file path is required.');
  let full = String(filePath).trim();
  if (!path.isAbsolute(full)) full = path.resolve(PROJECT_ROOT, full);
  const rel = path.relative(PROJECT_ROOT, full).replace(/\\/g, '/');
  if (rel.startsWith('..')) {
    return { text: `Refusing to read "${filePath}" — it's outside the project.`, error: 'Path outside project' };
  }
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return { text: `File not found: ${rel}`, error: 'File not found' };
  }
  const ext = path.extname(full).toLowerCase();
  if (!READABLE_TEXT_EXT.has(ext)) {
    const sizeKb = Math.round(fs.statSync(full).size / 1024);
    return { text: `"${rel}" is a binary file (${ext || 'no extension'}, ${sizeKb} KB). It cannot be read as text. Maybe open it via a URL or describe its contents instead.`, error: 'Binary file' };
  }
  let content = '';
  try {
    if (ext === '.pub') {
      const text = Buffer.from(fs.readFileSync(full)).toString('utf16le');
      content = text.replace(/[^\x20-\x7E\t\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
    } else {
      content = fs.readFileSync(full, 'utf8');
      if (ext === '.html' || ext === '.htm') content = stripHtml(content);
    }
  } catch (err) {
    return { text: `Failed to read "${rel}": ${String(err?.message || err)}`, error: String(err?.message || err) };
  }
  const trimmed = content.replace(/\s+/g, ' ').trim();
  return {
    text: `Read file: ${rel} (${content.length} chars)\nContent (first ${maxChars} chars):\n${trimmed.slice(0, maxChars)}`,
    path: rel,
    content: trimmed.slice(0, maxChars),
    length: content.length,
  };
}

async function viewKnowledge({ source = 'all', maxChars = 4000 }) {
  const sourceNorm = String(source || 'all').toLowerCase();
  const parts = [];
  const pushSource = (label, data) => {
    if (data && data.length) parts.push(`\n=== ${label} ===\n${String(data).slice(0, maxChars)}`);
  };
  if (sourceNorm === 'all' || sourceNorm === 'manual') {
    const manual = readManualBrain();
    if (manual.length) pushSource('MANUAL BRAND KNOWLEDGE', manual.map((e) => `[${e.type}] ${e.title || e.name || e.url || e.id}: ${String(e.content || e.description || '').slice(0, 500)}`).join('\n'));
  }
  if (sourceNorm === 'all' || sourceNorm === 'brief') {
    const brief = readBrief();
    if (brief) pushSource('BRAND BRIEF', JSON.stringify(brief, null, 2).slice(0, maxChars));
  }
  if (sourceNorm === 'all' || sourceNorm === 'raw') {
    const raw = readRaw();
    if (raw.length) pushSource('STORED MARKETING SAMPLES', raw.slice(-15).map((e) => {
      const media = Array.isArray(e.media) && e.media.length ? ` [media: ${e.media.map((m) => m.type + ':' + m.url).join(', ')}]` : '';
      return `[${e.channel}] ${e.source}: ${String(e.text).slice(0, 200)}${media}`;
    }).join('\n'));
  }
  if (sourceNorm === 'all' || sourceNorm === 'brain') {
    const brain = readMarketingBrain();
    if (brain) pushSource('MARKETING BRAIN (top-level keys)', JSON.stringify(Object.keys(brain || {}), null, 2));
  }
  if (!parts.length) return { text: 'No ${sourceNorm} knowledge entries found yet. Use the Brand Brain panel to pull or add knowledge.', source: sourceNorm };
  return { text: `Current brand knowledge (${sourceNorm}):\n${parts.join('\n')}`, source: sourceNorm };
}

/* ---------------- Agent management & delegation tools ---------------- */

async function listGenieAgents(q = '') {
  const all = listAgents();
  const query = String(q || '').toLowerCase().trim();
  const agentList = query ? all.filter((a) => a.name.toLowerCase().includes(query) || a.content.toLowerCase().includes(query)) : all;
  return {
    text: agentList.length
      ? `Available agents (${agentList.length}):\n${agentList.map((a) => `- ${a.name} (${a.size} bytes, updated ${a.updatedAt.slice(0, 10)})`).join('\n')}`
      : 'No agents found. Use create_agent to build one.',
    agents: agentList.map(({ id, name, size, updatedAt, content }) => ({ id, name, size, updatedAt, preview: content.slice(0, 160) })),
  };
}

// The agent tools historically disagreed on the identifier key: run_agent
// documented `{ agent }` while create/read/update/delete required `{ name }`.
// The Genie therefore passed `agent` to delete_agent and got "An agent name is
// required" even when the agent existed in the registry. Accept every common
// alias here so one identifier works for every agent operation.
function agentIdentifier(params = {}) {
  return String(params.name || params.agent || params.agent_name || params.agentName || params.id || '').trim();
}

async function createGenieAgent(params = {}) {
  const safeName = agentIdentifier(params);
  const { content = '', instructions = '' } = params;
  if (!safeName) throw new Error('An agent name is required.');
  const existing = listAgents().some((a) => a.name.toLowerCase() === safeName.toLowerCase());
  if (existing) throw new Error(`Agent "${safeName}" already exists. Use update_agent to change it.`);

  let body = content;
  if (!body && instructions) {
    body = `# ${safeName} Agent\n\nYou are a specialist sub-agent reporting to the AI CEO of pctechguyonline.\n\n## Instructions\n${instructions}\n\n## Working practice\n- Act autonomously toward the goal you are given.\n- Return finished, on-brand, ready-to-use output respecting UK English.\n- Flag risks and what you need (data, brand brief, channels) up to the CEO.\n`;
  }
  const agent = writeAgent({ name: safeName, content: body });
  return {
    text: `Agent "${agent.name}" created (${agent.size} bytes). Use run_agent to delegate work to it.`,
    agent: { id: agent.id, name: agent.name, size: agent.size, updatedAt: agent.updatedAt, content: agent.content },
  };
}

async function readGenieAgent(params = {}) {
  const name = agentIdentifier(params);
  if (!name) throw new Error('An agent name is required.');
  let agent;
  try { agent = readAgent(name); } catch (err) { throw new Error(String(err?.message || err)); }
  return {
    text: `Agent "${agent.name}" (${agent.size} bytes, updated ${agent.updatedAt.slice(0, 10)}):\n\n${agent.content}`,
    agent: { id: agent.id, name: agent.name, size: agent.size, updatedAt: agent.updatedAt, content: agent.content },
  };
}

async function updateGenieAgent(params = {}) {
  const name = agentIdentifier(params);
  const { content = '', instructions = '' } = params;
  if (!name) throw new Error('An agent name is required.');
  const existing = readAgent(name);
  let body = content;
  if (!body && instructions) {
    body = `# ${existing.name} Agent\n\nYou are a specialist sub-agent reporting to the AI CEO of pctechguyonline.\n\n## Instructions\n${instructions}\n\n## Working practice\n- Act autonomously toward the goal you are given.\n- Return finished, on-brand, ready-to-use output respecting UK English.\n- Flag risks and what you need (data, brand brief, channels) up to the CEO.\n`;
  }
  if (!body) throw new Error('No content or instructions supplied to update the agent with.');
  const agent = writeAgent({ name, content: body });
  return {
    text: `Agent "${agent.name}" updated (${agent.size} bytes).`,
    agent: { id: agent.id, name: agent.name, size: agent.size, updatedAt: agent.updatedAt, content: agent.content },
  };
}

async function deleteGenieAgent(params = {}) {
  const name = agentIdentifier(params);
  if (!name) throw new Error('An agent name is required.');
  const result = deleteAgent(name);
  const removed = result?.deleted === true;
  return removed
    ? { text: `Agent "${name}" deleted.${result.seeded ? ' The shipped definition returns on the next cold start.' : ''}`, deleted: true, seeded: !!result.seeded }
    : { text: result?.message || `Agent "${name}" not found — nothing deleted.`, deleted: false, seeded: !!result?.seeded };
}

function platformRules(platform) {
  const rules = {
    tiktok: { maxCaption: 2200, maxHashtags: 5, tone: 'energetic, direct, Gen-Z-friendly, short punchy sentences', cta: 'Follow for more, link in bio' },
    instagram: { maxCaption: 2200, maxHashtags: 30, tone: 'visual-first, lifestyle, aspirational', cta: 'Save this, tag a mate' },
    facebook: { maxCaption: 63206, maxHashtags: 3, tone: 'conversational, community-focused, slightly longer form', cta: 'Share your thoughts below' },
    x: { maxCaption: 280, maxHashtags: 3, tone: 'ultra-concise, punchy, news-worthy', cta: 'RT if you agree' },
    reddit: { maxCaption: 500, maxHashtags: 0, tone: 'authentic, community-first, value-driven, NEVER salesy', cta: 'Happy to answer questions', note: 'Use subreddit flair, not hashtags. No emoji in titles.' },
    youtube: { maxCaption: 5000, maxHashtags: 15, tone: 'informative, keyword-rich, with subscribe CTA', cta: 'Subscribe, like, hit the bell' },
  };
  return rules[platform] || { maxCaption: 2000, maxHashtags: 5, tone: 'professional', cta: 'Check out our website' };
}

async function runGenieAgent(params = {}) {
  const agent = agentIdentifier(params);
  const { topic, platforms = ['tiktok', 'instagram', 'youtube'], proof = true } = params;
  if (!agent) throw new Error('An agent name is required.');
  if (!topic) throw new Error('A topic is required.');
  const platList = Array.isArray(platforms) && platforms.length ? platforms : ['tiktok', 'instagram', 'youtube'];

  let agentPrompt = '';
  try { agentPrompt = readAgent(agent).content; } catch { throw new Error(`Agent "${agent}" not found.`); }

  await primeGenieLessons();
  const verifiedLessons = genieLessonsContext();

  // Generate content per platform in-process (runs without needing the child-process script)
  const genPerPlatform = [];
  const sysProof = proof !== false ? brandProofContext() : '';
  for (const platform of platList) {
    try {
      const rules = platformRules(platform);
      const system = `You are a social media content expert for ${getPrimaryDomain()}, a UK custom PC retailer.
${agentPrompt ? `\nAgent instructions:\n${agentPrompt}\n` : ''}
${sysProof}
${verifiedLessons}
You are a specialist reporting to Genie. Use the provided knowledge and verified lessons, flag missing evidence and platform constraints, and return a draft for the CEO to verify. A draft does not establish that it was published or converted.
Generate a single ${platform.toUpperCase()} post for this topic. Follow the agent's instructions and the brand voice.
Platform rules:
- Tone: ${rules.tone}
- Max caption: ${rules.maxCaption} characters
- Max hashtags: ${rules.maxHashtags}${rules.note ? `\n- Special note: ${rules.note}` : ''}
- UK English throughout. Sound like a real enthusiast, not corporate marketing.`;
      const user = `Topic: "${topic}"\nPlatform: ${platform}\nReturn JSON: {"title":"","caption":"","hashtags":[],"subreddit":"","flair":""}`;
      const raw = await generateText({ system, prompt: user, json: true, temperature: 0.7, maxTokens: 2000 });
      let data;
      try { data = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw; }
      catch { data = { caption: String(raw || '') }; }
      if (data.caption && data.caption.length > rules.maxCaption) data.caption = data.caption.slice(0, rules.maxCaption - 3) + '...';
      genPerPlatform.push({ platform, ok: true, content: data, dryRun: true });
    } catch (err) {
      genPerPlatform.push({ platform, ok: false, error: String(err?.message || err) });
    }
  }

  // Optional brand proof pass on generated captions
  let proofResult = null;
  if (proof !== false) {
    const captions = genPerPlatform.filter((p) => p.ok).map((p) => p.content.caption || '').join('\n\n');
    if (captions.trim()) proofResult = await proofMarketing({ content: captions, useLLM: true });
  }

  const summary = genPerPlatform.map((p) => `${p.platform}: ${p.ok ? 'generated' : `FAILED (${p.error})`}`).join('\n');
  return {
    text: `Ran agent "${agent}" on "${topic}" for ${platList.join(', ')}.\n${summary}${proofResult ? `\n\nBRAND PROOF: score ${proofResult.score}/100 (${proofResult.passed ? 'passes' : 'needs revision'}) — ${(proofResult.recommendations || []).slice(0, 3).join('; ') || (proofResult.issues || []).slice(0, 3).join('; ') || 'on-brand'}` : ''}\n\nGenerated content (dry-run — review before publishing):`,
    results: genPerPlatform,
    proof: proofResult,
    agent: agent,
    topic: topic,
  };
}

/* ---------------- Brand proofing tool ---------------- */

async function proofMarketingTool({ content, source = '' }) {
  if (!content) throw new Error('Content to proof is required.');
  const ref = brandProofContext();
  const proof = await proofMarketing({ content, reference: ref, useLLM: true });
  const recs = (proof.recommendations || []).slice(0, 8);
  const issues = (proof.issues || []).slice(0, 8);
  const strengths = (proof.strengths || []).slice(0, 8);
  return {
    text: `Brand proof of ${source ? `"${source}"` : 'content'} completed.\nScore: ${proof.score}/100 (${proof.passed ? 'PASSES — on-brand' : 'FAILS — needs revision'})\n${strengths.length ? `Strengths: ${strengths.join('; ')}\n` : ''}${issues.length ? `Issues: ${issues.join('; ')}\n` : ''}${recs.length ? `Recommendations: ${recs.join('; ')}` : 'No issues found — safe to run with this content.'}`,
    score: proof.score,
    passed: proof.passed,
    strengths,
    issues,
    recommendations: recs,
    reference: ref.slice(0, 4000),
  };
}

/* ---------------- Model alteration tool ---------------- */

async function alterModelTool({ model, provider, ollamaModel, geminiModel, cloudModel, reason = '' }) {
  const patch = {};
  const current = llmProviderInfo();
  const before = { provider: current.provider, model: current.model };

  const targetProvider = String(provider || current.provider || '').toLowerCase();
  if (targetProvider && ['ollama', 'openai', 'gemini', 'openai-compatible', 'cloud'].includes(targetProvider)) {
    patch.llmProvider = targetProvider === 'cloud' ? 'openai-compatible' : targetProvider;
  }

  const plainModel = String(model || '').trim();
  if (plainModel) {
    const tgt = String(patch.llmProvider || current.provider).toLowerCase();
    if (tgt === 'ollama') patch.ollamaModel = plainModel;
    else if (tgt === 'gemini') patch.geminiModel = plainModel;
    else patch.cloudModel = plainModel;
  }
  if (String(ollamaModel || '').trim()) patch.ollamaModel = String(ollamaModel).trim();
  if (String(geminiModel || '').trim()) patch.geminiModel = String(geminiModel).trim();
  if (String(cloudModel || '').trim()) patch.cloudModel = String(cloudModel).trim();

  if (Object.keys(patch).length === 0) {
    return {
      ok: false,
      text: `No model change requested. Currently running: ${before.provider} / ${before.model}. Pass model, provider, ollamaModel, geminiModel or cloudModel to switch.`,
      before,
      error: 'No change requested',
    };
  }

  applyRuntimeSettings(patch);
  const after = llmProviderInfo();
  const newModel = patch.cloudModel || patch.geminiModel || patch.ollamaModel || '';
  return {
    ok: true,
    text: `LLM runtime ${reason ? `for "${reason}": ` : ''}switched from ${before.provider}/${before.model} to ${after.provider}/${after.model}.${newModel ? ` Now running on "${newModel}".` : ''}`,
    before,
    after: { provider: after.provider, model: after.model },
    applied: patch,
    note: 'This takes effect immediately for the next LLM generation in this process. For a permanent switch across restarts, also update your .env.local (OLLAMA_MODEL / GEMINI_MODEL / CLOUD_API_URL / LLM_PROVIDER).',
  };
}

/* ---------------- Workforce, goals & accountability tools ---------------- */

function workforceSummaryTool({ detailed = false } = {}) {
  const w = workerSummary();
  const g = goalSummary();
  const ledger = readLedger().slice(0, 15);
  const lines = [
    `You command ${w.total} worker(s) (${w.active} active, ${w.totalRuns} total runs).`,
    `Goals: ${g.total} total — ${g.active} active, ${g.met} met, ${g.behind} behind, ${g.dropped} dropped.`,
  ];
  if (detailed) {
    lines.push('\nWORKERS:');
    for (const wk of w.workers) lines.push(`- ${wk.name} (${wk.role}) — ${wk.focus || 'general'} — ${wk.runs} runs, ${wk.status}`);
    lines.push('\nGOALS:');
    for (const x of g.goals.filter((y) => y.status !== 'dropped')) lines.push(`- [${x.priority}] ${x.goal} — ${x.current}/${x.target ?? 'n/a'} ${x.metric} — ${x.status}${x.deadline ? ` (by ${x.deadline})` : ''}`);
    lines.push('\nRECENT ACTIVITY:');
    for (const l of ledger) lines.push(`- ${l.at.slice(0, 16).replace('T', ' ')}: ${l.action} ${l.name || l.goal || l.topic || ''}`);
  }
  return { text: lines.join('\n'), workers: w, goals: g, ledger };
}

async function setGoalTool({ goal, metric = '', target, deadline = '', priority = 'medium', worker = '', department = '' } = {}) {
  if (!goal) throw new Error('A goal is required.');
  let owner = 'genie';
  let dept = '';
  if (department) {
    await primeOrg();
    const org = readOrg();
    const candidate = org.departments.find(item => item.id === department || item.name.toLowerCase() === String(department).trim().toLowerCase());
    if (!candidate) throw new Error(`Department "${department}" not found.`);
    const head = org.members.find(member => member.id === candidate.headId && (!member.status || member.status === 'active'));
    if (!head) throw new Error(`Department "${department}" has no active head to own this goal.`);
    owner = head.name;
    dept = candidate.id;
  }
  const g = createGoal({ goal, metric, target, deadline, priority, owner, dept });
  if (worker) {
    const wf = readWorkers().find((x) => x.name && worker.toLowerCase().includes(x.name.toLowerCase()));
    if (wf) updateWorker(wf.id, { goalId: g.id });
  }
  return {
    ok: true,
    text: `Goal set: "${g.goal}" (${g.metric ? `${g.current}/${g.target ?? 'n/a'} ${g.metric}` : 'no metric'}, priority ${g.priority}, ${g.deadline ? `deadline ${g.deadline}` : 'open-ended'}). Owner: ${dept ? owner : 'The Genie (CEO)'}. Log progress with update_goal and review with goal_review.`,
    goal: g,
  };
}

function goalReviewTool({ id, onlyBehind = false } = {}) {
  const g = goalSummary();
  let goals = g.goals;
  if (id) {
    const one = goals.find((x) => x.id === id);
    if (!one) throw new Error(`Goal ${id} not found.`);
    goals = [one];
  }
  if (onlyBehind) goals = goals.filter((x) => x.status === 'behind' || (x.deadline && new Date(x.deadline).getTime() < Date.now()));

  const lines = [];
  for (const x of goals.filter((y) => y.status !== 'dropped')) {
    const progress = x.target ? `${Math.round((x.current / x.target) * 100)}%` : 'n/a';
    const statusNote = x.status === 'met' ? 'MET ✓' : x.status === 'behind' ? 'BEHIND — needs action now' : x.target ? `on track (${progress})` : 'active';
    lines.push(`- [${x.priority}] ${x.goal} — ${x.current}/${x.target ?? 'n/a'} ${x.metric} — ${statusNote}${x.deadline ? ` (deadline ${x.deadline})` : ''}${x.notes ? ` — notes: ${x.notes}` : ''}`);
  }
  return {
    ok: true,
    text: `ACCOUNTABILITY REVIEW — you are the owner of these goals. ${lines.length ? `\n${lines.join('\n')}` : 'No active goals yet.'}\n\nYou must drive these forward, assign workers, run tools, and report progress to the Boss. A CEO is judged on results.`,
    goals: goals.filter((y) => y.status !== 'dropped'),
  };
}

async function updateGoalTool({ id, current, status, notes } = {}) {
  if (!id) throw new Error('A goal id is required (use workforce_status to see ids).');
  const patch = {};
  if (current !== undefined && current !== '') patch.current = Number(current);
  if (status) patch.status = status;
  if (notes !== undefined) patch.notes = String(notes);
  const result = updateGoal(id, patch);
  if (!result) throw new Error(`Goal ${id} not found.`);
  const g = result.after;
  return {
    ok: true,
    text: `Goal progress updated: "${g.goal}" → ${g.current}/${g.target ?? 'n/a'} ${g.metric} — status ${g.status}.`,
    goal: g,
  };
}

/* ---------------- Organisation hierarchy tools ---------------- */

function orgStatusTool({ detailed = false } = {}) {
  const chart = orgChart();
  const lines = [
    `ORGANISATION — Owner: ${chart.owner?.name || 'Simon'} → You (CEO/COO) → ${chart.totals.departments} departments, ${chart.totals.members} members (${chart.totals.byLevel.senior} senior, ${chart.totals.byLevel.manager} manager, ${chart.totals.byLevel.worker} worker).`,
  ];
  if (detailed) {
    for (const d of chart.departments) {
      const people = d.head ? [`head: ${d.head.name}`] : ['head: none'];
      people.push(...d.team.map((m) => `${m.name} (${m.level})`));
      lines.push(`\n${d.name}${d.mandate ? ` — ${d.mandate}` : ''}\n  ${people.join('\n  ')}`);
    }
    if (chart.unassigned.length) lines.push(`\nUnassigned: ${chart.unassigned.map((m) => m.name).join(', ')}`);
  } else {
    lines.push(...chart.departments.map((d) => `- ${d.name} → ${d.head ? d.head.name : 'no head'}`));
    if (chart.totals.tasksOpen) lines.push(`Open delegated tasks: ${chart.totals.tasksOpen}`);
  }
  return { ok: true, text: lines.join('\n'), chart };
}

function createDepartmentTool({ name, mandate = '', headName = '', note = '' } = {}) {
  if (!name) throw new Error('A department name is required.');
  const res = addDepartment({ name, mandate, note, headName: headName || null });
  const head = res.head ? ` Headed by ${res.head.name}.` : '';
  return { ok: true, text: `Department "${res.department.name}" created.${head} Manage it with hire (add members) and delegate (assign tasks).`, department: res.department };
}

function hireTool({ name, level = 'worker', department = '', role = '', focus = '', reportsTo = '', agentFile = '' } = {}) {
  if (!name) throw new Error('A member name is required.');
  const org = readOrg();
  let deptId = null;
  if (department) {
    const d = org.departments.find((x) => x.name.toLowerCase() === String(department).toLowerCase());
    if (!d) throw new Error(`Department "${department}" not found — create it first or use a listed dept name.`);
    deptId = d.id;
  }
  let reportsToId = null;
  if (reportsTo) {
    const boss = org.members.find((m) => m.name.toLowerCase() === String(reportsTo).toLowerCase());
    if (!boss) throw new Error(`Reports-to member "${reportsTo}" not found.`);
    reportsToId = boss.id;
  }
  const member = addMember({ name, level, deptId, role, focus, reportsTo: reportsToId, agentFile });
  return {
    ok: true,
    text: `${member.name} hired as ${member.role || `${level} member`}${member.deptId ? ` in ${org.departments.find((d) => d.id === member.deptId)?.name || 'dept'}` : ''}. Their id: ${member.id}. Delegate their first task with delegate.`,
    member,
  };
}

function promoteTool({ member, level = 'manager' }) {
  if (!member) throw new Error('A member name is required.');
  const org = readOrg();
  const m = org.members.find((x) => x.name.toLowerCase() === String(member).toLowerCase());
  if (!m) throw new Error(`Member "${member}" not found.`);
  if (!LEVELS[level]) throw new Error(`Unknown level "${level}". Valid: senior | manager | worker.`);
  const res = promoteMember(m.id, level);
  const note = level === LEVELS.senior && m.level !== LEVELS.senior ? ` They are now a senior — make them a department head with the ${'create_department'} headName or ${'hire'} reporting rules.` : '';
  return { ok: true, text: `${res.text}${note} Their chain: ${reportChain(res.member)}`, member: res.member };
}

function delegateTool({ task, to, department = '', priority = 'medium', goalId = '', notes = '', taskType = '' } = {}) {
  if (!task) throw new Error('A task is required.');
  if (!to) throw new Error('An assignee (member name) is required.');
  const org = readOrg();
  const assignee = org.members.find((x) => x.name.toLowerCase() === String(to).toLowerCase());
  if (!assignee) throw new Error(`Member "${to}" not found. Use org_status to list members.`);
  let deptId = assignee.deptId;
  if (department) {
    const d = org.departments.find((x) => x.name.toLowerCase() === String(department).toLowerCase());
    if (!d) throw new Error(`Department "${department}" not found.`);
    deptId = d.id;
  }
  const t = assignTask({ title: task, deptId, assigneeId: assignee.id, assignedBy: 'genie', priority, goalId, notes, taskType });
  return {
    ok: true,
    text: `Delegated to ${assignee.name}: "${t.title}" [${priority}]. Their chain: ${reportChain(assignee)}. Track it with org_status; mark complete with complete_task.`,
    task: t,
  };
}

/** Render a member's reporting chain from worker → … → genie. */
function reportChain(member) {
  const org = readOrg();
  const chain = [];
  let current = member;
  let guard = 0;
  while (current && guard++ < 6) {
    chain.push(current.name);
    if (current.level === LEVELS.senior) break;
    current = current.reportsTo ? org.members.find((m) => m.id === current.reportsTo) : null;
  }
  return `${chain.join(' → ')} → The Genie (CEO)`;
}

function completeTaskTool({ task, result = '', notes = '', evidence = null } = {}) {
  if (!task) throw new Error('A task id or title is required.');
  const org = readOrg();
  const t = org.tasks.find((x) => x.id === task || x.title.toLowerCase() === String(task).toLowerCase());
  if (!t) throw new Error(`Task "${task}" not found.`);
  const done = setTaskStatus(t.id, 'done', { result, notes, evidence });
  const assignee = org.members.find((m) => m.id === t.assigneeId);
  return {
    ok: true,
    text: `Task complete: "${done.title}"${assignee ? ` by ${assignee.name}` : ''}${result ? ` — ${result.slice(0, 200)}` : ''}. Log any goal progress with update_goal.`,
    task: done,
  };
}

function reviewTeamTool({ member = '', rating = null, notes = '' } = {}) {
  if (!member) throw new Error('A member name is required.');
  const org = readOrg();
  const m = org.members.find((x) => x.name.toLowerCase() === String(member).toLowerCase());
  if (!m) throw new Error(`Member "${member}" not found.`);
  const review = reviewMember({ memberId: m.id, by: 'genie', rating, notes });
  return {
    ok: true,
    text: `Reviewed ${m.name}: ${review.rating != null ? `${review.rating}/5` : 'no rating'}${review.notes ? ` — ${review.notes}` : ''}. This feeds their performance record.`,
    review,
  };
}

/* ---------------- Workforce orchestration tools ---------------- */
/*
 * These three close the loop the org chart only described: bootstrap the real
 * workforce, route work to a credible owner, and execute it through that owner's
 * own saved prompt-agent with a QA gate before anything is called done.
 *
 * Verified against the real signatures before being wired in, because the
 * obvious way to get this wrong is invisible:
 *   createGenieAgent -> { text, agent: { id, name, ... } }   (agent.id, not agent)
 *   runGenieAgent    -> { text, results, proof, agent }
 *   delegateTool     -> { ok, text, task }
 *   completeTaskTool -> { ok, text, task }
 *   reviewTeamTool   -> { ok, text, review }
 *   addDepartment    -> { department, head }
 *   addMember        -> the member
 * Every one of those shapes is what the code below relies on.
 */

const wfNormalise = (v) => String(v || '').trim().toLowerCase();

/**
 * Words that must never count as evidence of a match.
 *
 * Found by testing the router, not by reading it. Task "qqqqwwww polish the
 * onboarding email sequence for trial users" was routed to "Lead Scout" because
 * his haystack contained the substring "the" and the scorer did naive substring
 * matching on every word longer than two characters. A router that matches on
 * "the" is not routing, it is guessing - and it guesses confidently.
 */
const WF_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'our', 'are', 'was', 'were',
  'has', 'have', 'not', 'but', 'all', 'any', 'can', 'will', 'should', 'their', 'them', 'they',
  'its', 'his', 'her', 'one', 'two', 'new', 'old', 'get', 'set', 'add', 'use', 'make', 'need',
  'also', 'more', 'than', 'then', 'when', 'what', 'which', 'who', 'how', 'why', 'out', 'off',
  'over', 'under', 'about', 'after', 'before', 'between', 'during', 'above', 'below', 'very',
  'just', 'only', 'some', 'such', 'each', 'both', 'few', 'most', 'other', 'same', 'own', 'too',
  'per', 'via', 'own', 'onto', 'upon', 'them', 'does', 'doing', 'done', 'each', 'ever',
]);

/** Significant words in a task: long enough, and not filler. */
function wfTaskWords(task) {
  return wfNormalise(task)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !WF_STOPWORDS.has(w));
}

/** Await the durable org write and fail loudly if it did not land. */
async function persistOrg() {
  const storage = await flushOrg();
  if (storage && storage.ok === false) throw new Error(storage.error || 'Organisation persistence failed.');
  return storage;
}

/** TASK 1: apply the full workforce seed, then persist before returning. */
async function bootstrapWorkforceTool() {
  // primeOrg() is not optional. Without it the seed reads a cold cache and every
  // addDepartment/addMember starts from a value that may not be what is stored,
  // which is the difference between updating existing heads and creating a
  // duplicate department.
  await primeOrg();
  const { seedFullWorkforce } = await import('./full-workforce-seed.js');
  const seeded = seedFullWorkforce();
  const storage = await persistOrg();
  const bits = [`Full workforce bootstrapped: ${seeded.departments} departments, ${seeded.members} members persisted.`];
  if (seeded.warning) bits.push(seeded.warning);
  if (seeded.warning2) bits.push(seeded.warning2);
  return { ok: true, text: bits.join(' '), seeded, storage };
}

/**
 * Score how well a member fits a task.
 *
 * Keyword evidence is weighted ABOVE the structural bonuses on purpose. With a
 * flat +2 for "is a worker with an agent file", the task "calculate margin on a
 * 1440p gaming build" tied at 12 between the Pricing Agent (whose role literally
 * says "Calculates prices and margins") and any Sales-department member with an
 * agent file - and the tie broke by array order, so it handed a pricing question
 * to a lead scout. Evidence has to outrank seniority-of-role.
 */
function scoreMember(member, task, department = '', org = null) {
  if (member.status && member.status !== 'active') return { score: -1, keywordHits: 0 };
  const hay = wfNormalise([member.name, member.role, member.focus, member.agentFile].filter(Boolean).join(' '));
  const words = wfTaskWords(task);
  const keywordHits = words.reduce((n, w) => (hay.includes(w) ? 1 : 0), 0);

  let score = keywordHits * 3;
  if (department && member.deptId && org) {
    const d = org.departments.find((x) => x.id === member.deptId);
    if (d && wfNormalise(d.name) === wfNormalise(department)) score += 8;
  }
  if (member.agentFile) score += 2;
  if (member.level === LEVELS.worker) score += 1;
  return { score, keywordHits };
}

/**
 * Find the best active member for a task, or null when nobody credibly fits.
 *
 * "Credibly" means at least one significant task word appears in their name,
 * role, focus or agent file, OR they are in an explicitly named department.
 * Anything less and it refuses, so the caller can create a specialist rather
 * than mis-delegating.
 *
 * Ties are broken deterministically - most keyword evidence, then most senior
 * role, then alphabetically - so the same task always routes to the same person.
 * An arbitrary tie-break is how "margin" work reached a lead scout.
 */
function findBestMember(task, department = '') {
  const org = readOrg();
  const words = wfTaskWords(task);
  const scored = org.members
    .map((member) => {
      const { score, keywordHits } = scoreMember(member, task, department, org);
      return { member, score, keywordHits };
    })
    .filter((x) => x.score >= 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.keywordHits - a.keywordHits ||
        // senior(0) / manager(1) / worker(2) - prefer the more senior owner
        // Prefer the more senior owner. 'head' was added to the ladder when the
        // Boss specified Senior Manager -> Head -> Worker; omitting it here would
        // make indexOf() return -1 and rank a Head as MORE senior than a
        // Senior Manager, inverting the tie-break exactly where it matters.
        (['senior', 'manager', 'head', 'worker'].indexOf(a.member.level) - ['senior', 'manager', 'head', 'worker'].indexOf(b.member.level)) ||
        a.member.name.localeCompare(b.member.name)
    );

  const best = scored[0];
  if (!best) return null;

  const hay = wfNormalise([best.member.name, best.member.role, best.member.focus, best.member.agentFile].filter(Boolean).join(' '));
  const hasKeyword = best.keywordHits > 0 && words.some((w) => hay.includes(w));
  const deptMatch = !!(
    department && best.member.deptId &&
    wfNormalise((org.departments.find((d) => d.id === best.member.deptId) || {}).name) === wfNormalise(department)
  );
  if (!hasKeyword && !deptMatch) return null;
  return { ...best, hasKeyword, deptMatch };
}

function findSavedAgentForMember(member) {
  if (!member) return null;
  const agents = listAgents();
  const wanted = [member.agentFile, member.name].filter(Boolean).map(wfNormalise);
  return agents.find((a) => wanted.includes(wfNormalise(a.id)) || wanted.includes(wfNormalise(a.name))) || null;
}

/** TASK 2: route and delegate work, creating ONE non-recursive specialist if nobody fits. */
async function routeWorkforceTaskTool({ task, department = '', priority = 'medium', goalId = '', notes = '', createIfMissing = true } = {}) {
  if (!task) throw new Error('A task is required.');
  await primeOrg();

  let match = findBestMember(task, department);
  let createdMember = null;
  let createdAgent = null;

  if (!match && createIfMissing !== false) {
    const org = readOrg();
    let dept = department ? org.departments.find((d) => wfNormalise(d.name) === wfNormalise(department)) : null;
    if (!dept) {
      dept = addDepartment({ name: department || 'Special Projects', mandate: `Specialist work: ${task}` }).department;
    }

    const baseName = `${String(task).replace(/[^a-z0-9 ]/gi, ' ').trim().split(/\s+/).slice(0, 5).join(' ')} Specialist` || 'Dynamic Specialist';
    let name = baseName;
    let suffix = 2;
    while (readOrg().members.some((m) => wfNormalise(m.name) === wfNormalise(name))) name = `${baseName} ${suffix++}`;

    createdAgent = await createGenieAgent({
      name,
      instructions: `Specialise in this business workload: ${task}. Work only on tasks explicitly delegated by Genie. Do not create other agents. Do not publish, spend money, contact customers, or change live systems unless the parent Genie workflow separately invokes an authorised tool for that action. Return evidence-based finished work and clearly flag missing facts.`,
    });

    const current = readOrg();
    const freshDept = current.departments.find((d) => wfNormalise(d.name) === wfNormalise(department || 'Special Projects')) || dept;
    const head = freshDept?.headId ? current.members.find((m) => m.id === freshDept.headId) : null;
    createdMember = addMember({
      name,
      level: LEVELS.worker,
      deptId: freshDept?.id || null,
      role: `Dynamic specialist for ${task}`,
      focus: task,
      reportsTo: head?.id || null,
      agentFile: createdAgent.agent?.id || createdAgent.agent?.name || name,
    });
    match = { member: createdMember, score: 1 };
  }

  if (!match?.member) throw new Error('No workforce member credibly matches this task, and creating a specialist is disabled.');

  const delegated = delegateTool({ task, to: match.member.name, department, priority, goalId, notes });
  const storage = await persistOrg();
  return {
    ok: true,
    text: `${delegated.text}${createdMember ? ` Created specialist ${createdMember.name} because no existing member credibly matched the workload.` : ''}`,
    member: match.member,
    matchedBy: createdMember ? 'created-specialist' : 'existing-member',
    task: delegated.task,
    createdMember,
    createdAgent: createdAgent?.agent || null,
    storage,
  };
}

/** TASK 3: execute delegated work through its saved prompt-agent, QA it, then complete/review. */
async function executeWorkforceTaskTool({ task, member = '', topic = '', platforms = ['facebook'], proof = true, minQaScore = 60 } = {}) {
  if (!task) throw new Error('A delegated task id or exact title is required.');
  await primeOrg();
  const org = readOrg();
  const delegated = org.tasks.find((t) => t.id === task || wfNormalise(t.title) === wfNormalise(task));
  if (!delegated) throw new Error(`Delegated task "${task}" not found.`);
  const assignee = member
    ? org.members.find((m) => wfNormalise(m.name) === wfNormalise(member))
    : org.members.find((m) => m.id === delegated.assigneeId);
  if (delegated.taskType !== 'social_draft') throw new Error('This executor runs social drafts only. Use the authorised runner for this task type.');
  if (delegated.status !== 'assigned' && delegated.status !== 'in_progress') throw new Error('This social draft task is not open for execution.');
  if (!assignee) throw new Error('The delegated task has no valid assignee.');

  const savedAgent = findSavedAgentForMember(assignee);
  if (!savedAgent) {
  if (assignee.id !== delegated.assigneeId) throw new Error('Reassign the task before running it as a different worker.');
    throw new Error(`${assignee.name} has no executable saved prompt-agent (agentFile "${assignee.agentFile || 'none'}"). Create or repair that agent file before execution - this tool will not invent one at execution time.`);
  }

  const run = await runGenieAgent({ agent: savedAgent.name, topic: topic || delegated.title, platforms, proof });

  const generated = (run.results || []).filter((x) => x.ok);
  const failed = (run.results || []).filter((x) => !x.ok);
  const qaScore = Number(run.proof?.score ?? (failed.length ? 0 : 100));
  const qaPassed = generated.length > 0 && failed.length === 0 && proof !== false &&
    run.proof?.passed === true && qaScore >= Number(minQaScore || 60);

  if (!qaPassed) {
    // QA rejected it, so the task stays OPEN and a poor review is recorded.
    // Completing a rejected task and calling it done is the failure mode this
    // gate exists to prevent.
    const review = reviewTeamTool({ member: assignee.name, rating: 2, notes: `Task ${delegated.id} failed QA. Score ${qaScore}.` });
    await persistOrg();
    return {
      ok: false,
      text: `Execution ran but QA REJECTED the result (score ${qaScore}${run.proof?.passed === false ? ', proof failed' : ''}). Task ${delegated.id} remains open for revision.`,
      run,
      qa: run.proof,
      qaScore,
      taskLeftOpen: true,
      review: review.review,
    };
  }

  const resultText = generated.map((x) => `${x.platform}: ${String(x.content?.caption || '').slice(0, 500)}`).join('\n');
  const completed = completeTaskTool({ task: delegated.id, result: resultText, notes: `Draft QA passed at ${qaScore}.`,
    evidence: { kind: 'draft', reference: `Workforce draft receipt ${delegated.id}` } });
  const review = reviewTeamTool({ member: assignee.name, rating: 5, notes: `Completed ${delegated.id}; QA passed at ${qaScore}.` });
  const storage = await persistOrg();
  return {
    ok: true,
    text: `Executed by ${assignee.name}; QA passed (${qaScore}); task marked complete.`,
    run,
    qa: run.proof,
    qaScore,
    completed: completed.task,
    review: review.review,
    storage,
  };
}

/* ---------------- Competitor probing tools ---------------- */

async function probeCompetitors({ focus = '', depth = 'medium' } = {}) {
  const items = readCompetitorItems();
  const grouped = {};
  for (const it of items) {
    if (!grouped[it.source]) grouped[it.source] = [];
    grouped[it.source].push(it);
  }
  const sourceList = Object.entries(grouped).map(([name, its]) => ({
    source: name,
    count: its.length,
    latest: its[0]?.title || '',
    topEngagement: its.reduce((best, i) => Math.max(best, i.reactions || 0), 0),
    topComments: its.reduce((best, i) => Math.max(best, i.comments || 0), 0),
  }));

  const brandProof = brandProofContext();
  const sys = `You are the AI CEO of a UK custom PC retailer probing your competitors: scan.co.uk, overclockers.co.uk, CyberPowerPC UK, PC Specialist. You extract the moves that work so you can beat them — offers, hooks, pricing, engagement, gaps they leave open.
${brandProof}
Given the real competitor activity below, produce STRICT JSON:
{"observations":["<what each competitor is doing that works>"],"engagement":[{"source","post","reactions","whyItWorked"}],"gaps":["<opportunities the competitors are missing you can win on>"],"offers":["<concrete offers/angles you can run to beat them>"],"angle":"one punchy recommended next move"}`
  const sample = items.slice(0, 25).map((i) => `[${i.source}] ${i.title} (${i.reactions ?? 0} reactions, ${i.comments ?? 0} comments)`).join('\n');
  const out = await generateText({ system: sys, prompt: `Competitor activity (${items.length} items):\n${sample}\n\nFocus: ${focus || 'find winning angles and gaps'}\nDepth: ${depth}`, temperature: 0.7, maxTokens: 900 });
  const parsed = extractJson(out);
  await logLedger({ kind: 'probe', action: 'competitors', detail: `probed ${items.length} competitor items` });

  return {
    ok: true,
    text: `Probed the competitor field (${items.length} items across ${sourceList.length} sources).\n${sourceList.map((s) => `- ${s.source}: ${s.count} items, best engagement ${s.topEngagement} reactions / ${s.topComments} comments`).join('\n')}\n\nOBSERVATIONS:\n${(parsed?.observations || []).map((o) => `- ${o}`).join('\n') || 'See data below.'}\n\nGAPS YOU CAN WIN ON:\n${(parsed?.gaps || []).map((g) => `- ${g}`).join('\n') || 'none'}\n\nANGLE: ${parsed?.angle || 'see data'}`,
    competitors: sourceList,
    observations: parsed?.observations || [],
    engagement: parsed?.engagement || [],
    gaps: parsed?.gaps || [],
    offers: parsed?.offers || [],
    angle: parsed?.angle || '',
    data: items.slice(0, 30),
  };
}

/* ---------------- Market research & buying-intent tools ---------------- */

async function marketResearch({ topics = [], queries = [], days = 7 } = {}) {
  const topicList = Array.isArray(topics) && topics.length ? topics : [
    'UK gaming PC market trends',
    'GPU availability and street prices UK',
    'PC component prices UK 2026',
    'UK custom PC builder demand',
  ];
  const results = [];
  for (const topic of topicList.slice(0, 4)) {
    try {
      const r = await researchTopic({ topic, save: true, maxResults: 6, maxPages: 3 });
      results.push({ topic, learned: r.learned || [], sources: (r.sources || []).length, ok: true });
    } catch (err) {
      results.push({ topic, ok: false, error: String(err?.message || err) });
    }
  }
  await logLedger({ kind: 'research', action: 'market', detail: `researched ${results.length} topics` });
  return {
    ok: true,
    text: `Market research completed across ${results.length} topics${days ? ` (${days}-day relevance window)` : ''}. Findings saved to your web-intelligence knowledgebase.\n${results.map((r) => r.ok ? `- ${r.topic}: ${r.learned.length} insights from ${r.sources} sources` : `- ${r.topic}: FAILED (${r.error})`).join('\n')}`,
    results,
  };
}

async function findBuyersUK({ queries = [], locations = ['uk'], limit = 15, createLeads = true } = {}) {
  const queryList = Array.isArray(queries) && queries.length ? queries : [
    'looking for gaming PC UK',
    'cheap gaming PC build',
    'PC building help UK',
    'budget gaming rig UK',
  ];
  const found = [];
  const seen = new Set();
  const scannedGroups = new Set();

  let token = '';
  try {
    const t = await getSocialToken('facebook');
    token = t.userToken || t.token || '';
  } catch {}

  const INTENT_RE = /(looking|want|need|budget|build|upgrade|recommend|gaming pc|under £|cheap|help me|advice|first pc|new pc|worth it|pc for|1080p|1440p|4k)/i;

  const capturePost = (p, g) => {
    const msg = String(p.message || '');
    if (msg.length < 20) return;
    if (!INTENT_RE.test(msg)) return;
    const key = p.permalink_url || `${g.id}|${msg.slice(0, 80)}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({
      platform: 'facebook',
      group: g.name || '',
      groupId: g.id || '',
      url: p.permalink_url || '',
      snippet: msg.slice(0, 300),
      posted: p.created_time || '',
      intent: 'buying',
    });
  };

  // 1) PRIMARY: sweep ALL groups Simon belongs to via /me/groups
  let myGroups = [];
  if (token) {
    try {
      myGroups = await fbMyGroups(token, 500);
    } catch {}
  }
  for (const g of myGroups) {
    scannedGroups.add(g.id);
    try {
      const posts = await fbGroupFeed(g.id, token, 10);
      for (const p of posts || []) capturePost(p, g);
    } catch {}
  }

  // 2) EXTEND: keyword-search the wider public group space for groups we are NOT in yet
  if (token) {
    for (const q of queryList.slice(0, 3)) {
      try {
        const groups = await fbSearchGroups(q, token, 12);
        for (const g of (groups || []).slice(0, 5)) {
          if (!g.id || scannedGroups.has(g.id)) continue;
          scannedGroups.add(g.id);
          try {
            const posts = await fbGroupFeed(g.id, token, 8);
            for (const p of (posts || [])) capturePost(p, g);
          } catch {}
        }
      } catch {}
    }
  }

  // 3) Web research: find UK/IE buyers, forums, subreddits, build requests
  let webBuyers = [];
  try {
    const r = await researchTopic({ topic: 'where UK gamers ask for PC buying advice', save: true, maxResults: 6, maxPages: 3 });
    webBuyers = (r.learned || []).slice(0, 6).map((x) => ({ insight: x.insight, source: x.source }));
  } catch {}

  const deduped = found.slice(0, limit);

  // 4) Feed matched buyers into the CRM pipeline (leads.csv + crm.json) so the
  //    Studio CRM panel shows them, scored and deduped.
  let created = 0;
  if (createLeads !== false) {
    for (const b of deduped.slice(0, 8)) {
      try {
        const lead = {
          name: b.snippet.split(/\s+/).slice(0, 3).join(' ') || 'Facebook buyer',
          platform: 'facebook',
          source: 'facebook-group-intent',
          url: b.url,
          groupId: b.groupId,
          groupName: b.group,
          messageSnippet: b.snippet,
          notes: `Detected buying intent from ${b.group || 'a UK group'}. ${b.url}\nSnippet: ${b.snippet}`,
        };
        const res = appendLead(lead);
        if (res.ok && res.added) created++;
        try { await createLead(lead); } catch {}
      } catch {}
    }
  }

  await logLedger({ kind: 'prospect', action: 'buyers', detail: `swept ${myGroups.length} of my groups + keyword search, found ${deduped.length} UK/IE buyers, added ${created} to pipeline` });

  return {
    ok: true,
    found: deduped.length,
    groupsScanned: myGroups.length,
    createdLeads: created,
    text: `Hunted the UK/IE market for PC buyers. Swept ${myGroups.length} of your Facebook groups, plus keyword + web research. Found ${deduped.length} people looking to buy/build — ${created} new leads in your CRM pipeline.\n${deduped.slice(0, 8).map((b) => `- [${b.group || 'web'}] ${b.snippet.slice(0, 90)}`).join('\n')}\n${webBuyers.length ? `\nResearch on where buyers ask:\n${webBuyers.map((w) => `- ${w.insight}`).join('\n')}` : ''}`,
    buyers: deduped,
    webResearch: webBuyers,
  };
}

/* ---------------- Sales channel & OEM programme tools ---------------- */

async function salesChannelsResearch({ channels = [] } = {}) {
  const primary = getPrimaryDomain();
  const channelList = Array.isArray(channels) && channels.length ? channels : [
    'Amazon UK Seller',
    'eBay UK seller',
    'Etsy/online store',
    'price comparison (PriceRunner, Idealo)',
    'OnBuy and other UK marketplaces',
  ];
  const results = [];
  for (const ch of channelList.slice(0, 5)) {
    try {
      const r = await researchTopic({ topic: `how to sell custom PCs on ${ch} UK registration steps £`, save: true, maxResults: 5, maxPages: 2 });
      results.push({ channel: ch, learned: r.learned || [], ok: true });
    } catch (err) {
      results.push({ channel: ch, ok: false, error: String(err?.message || err) });
    }
  }
  await logLedger({ kind: 'channel', action: 'sales_channels', detail: `researched ${results.length} channels for ${primary}` });
  return {
    ok: true,
    text: `Probed sales channels for ${primary} so you can sell beyond the website. Findings saved.\n${results.map((r) => r.ok ? `- ${r.channel}: ${r.learned.length} findings` : `- ${r.channel}: FAILED (${r.error})`).join('\n')}\n\nAim: open new routes to buyers — marketplace listings, price comparison feeds, cross-selling. Each needs registration; the research captures the exact steps + links. Use OEM/affiliate tools to get components cheap or free to make listings profitable.`,
    results,
  };
}

async function oemProgrammes({ brands = [], focus = 'samples, testing, affiliate, review' } = {}) {
  const brandList = Array.isArray(brands) && brands.length ? brands : [
    'NVIDIA GPU partner programme',
    'AMD samples and review programme',
    'Intel review and tester programme',
    'ASUS ROG partner programme',
    'Corsair affiliate programme',
  ];
  const results = [];
  for (const brand of brandList.slice(0, 5)) {
    try {
      const r = await researchTopic({ topic: `${brand} ${focus} how to apply UK media tester reviewer registration`, save: true, maxResults: 5, maxPages: 2 });
      results.push({ brand, learned: r.learned || [], ok: true });
    } catch (err) {
      results.push({ brand, ok: false, error: String(err?.message || err) });
    }
  }
  await logLedger({ kind: 'oem', action: 'programmes', detail: `researched ${results.length} OEM/component programmes` });
  return {
    ok: true,
    text: `Researched how to get ${getPrimaryDomain()} registered as a tester / reviewer / affiliate and secure OEM & component-brands samples.\n${results.map((r) => r.ok ? `- ${r.brand}: ${r.learned.length} findings` : `- ${r.brand}: FAILED (${r.error})`).join('\n')}\n\nEvery finding is saved to your web-intelligence knowledge. Use it to draft applications, build a media/press pack, and get hardware to review — turning free samples into content and sales.`,
    results,
  };
}

/* ---------------- Media URL / PUBLISHING reachability tool ---------------- */

async function mediaUrlTool({ set } = {}) {
  const { publicBaseUrl } = await import('./mediaUrl');
  const currentUrl = publicBaseUrl();
  const configured = String(CONFIG.publicBaseUrl || '').trim();

  // Probe reachability from an external/public perspective matters, but we test local HTTP here.
  let reachable = false;
  let reachDetail = 'untested';
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(`${currentUrl}/api/health`, { signal: ctrl.signal });
    clearTimeout(t);
    reachable = res.ok;
    reachDetail = `HTTP ${res.status}`;
  } catch (err) {
    reachDetail = `unreachable: ${String(err?.message || err).slice(0, 80)}`;
  }

  // Candidate HTTPS origins the media URL could be (from redirect URIs or LAN)
  let candidate = '';
  try {
    candidate = new URL(String(process.env.TIKTOK_REDIRECT_URI || '')).origin;
    if (candidate && candidate.includes('https')) {
      // prefer an https origin over the bare config
      if (!configured) candidate = candidate;
    }
  } catch {}

  const now = new Date().toISOString();
  let updated = null;
  const setValue = String(set || '').trim().replace(/\/+$/, '');
  if (setValue) {
    applyRuntimeSettings({ publicBaseUrl: setValue });
    updated = setValue;
  }

  const isLocal = /127\.0\.0\.1|localhost/i.test(currentUrl);
  const verdict = updated
    ? `Updated PUBLIC_BASE_URL to "${updated}". Re-run check_capabilities / the posting flow; media may still need a moment to be served.`
    : isLocal
      ? `Media URL is "${currentUrl}" (${isLocal ? 'LOCAL — Facebook/Instagram CANNOT fetch media from this address' : ''}). ${reachable ? `Reachable locally (${reachDetail}), but social platforms need a public HTTPS URL.` : `Not reachable (${reachDetail}).`} To publish media posts, the Boss must start a public tunnel (e.g. "ngrok http 3000" then copy the https URL), or point PUBLIC_BASE_URL to the public domain, then call set:"https://<your-public-url>" here or set it in Settings → Media/Integration.`
      : `Media URL is "${currentUrl}". Reachability: ${reachDetail}.`;

  return {
    ok: true,
    text: verdict,
    currentUrl,
    configured: configured || '(not set — using fallback)',
    reachable,
    reachDetail,
    candidateOrigin: candidate || '',
    local: isLocal,
    updated,
    action: updated
      ? 'PUBLIC_BASE_URL updated. Verify publishing now.'
      : isLocal
        ? 'Locate or start a public HTTPS tunnel/domain; run with set:"https://your-public-url" to store it.'
        : 'No change needed — verify reachability continues.',
    checkableAt: now,
  };
}

async function syncBrandBrain({ platforms = [], all = false } = {}) {
  const {
    pullSite,
    pullFacebook,
    pullInstagram,
    pullTikTok,
    pullYouTube,
    pullLocalAds,
    pullLocalHistory,
    pullProjects,
    mergeRaw,
  } = await import('./knowledge');
  const { CONFIG: cfg } = await import('./config');

  const want = (s) => all === true || (Array.isArray(platforms) && platforms.length === 0) || (Array.isArray(platforms) && platforms.includes(s));

  const jobs = [];
  const run = async (name, fn) => {
    try {
      const entries = await fn();
      return { source: name, ok: true, error: '', count: Array.isArray(entries) ? entries.length : 0, entries: Array.isArray(entries) ? entries : [] };
    } catch (e) {
      return { source: name, ok: false, error: String(e?.message || e).slice(0, 200), count: 0, entries: [] };
    }
  };

  if (want('site')) jobs.push(run('website', () => pullSite()));
  if (want('facebook')) jobs.push(run('facebook', () => pullFacebook(cfg.fbPageToken || cfg.fbUserToken)));
  if (want('instagram')) jobs.push(run('instagram', () => pullInstagram()));
  if (want('tiktok')) jobs.push(run('tiktok', () => pullTikTok()));
  if (want('youtube')) jobs.push(run('youtube', () => pullYouTube()));
  if (all) {
    jobs.push(run('ads', () => pullLocalAds()));
    jobs.push(run('history', () => pullLocalHistory()));
    jobs.push(run('projects', () => pullProjects()));
  }

  const results = await Promise.all(jobs);
  const remote = [];
  const local = [];
  for (const r of results) {
    if (!r.ok || !Array.isArray(r.entries)) continue;
    if (['website', 'facebook', 'instagram', 'tiktok', 'youtube'].includes(r.source)) remote.push(...r.entries);
    else local.push(...r.entries);
  }

  let merged = { total: 0, added: 0 };
  if (results.some((r) => r.ok)) merged = mergeRaw([...remote, ...local]);

  const lines = results.map((r) => `${r.source}: ${r.ok ? `${r.count} fetched` : `ERROR ${r.error}`}`).join('; ');
  return {
    ok: results.some((r) => r.ok),
    text: `Brand brain sync complete. New entries added: ${merged.added} (total in brain: ${merged.total}). ${lines}`,
    results: results.map(({ source, ok, error, count }) => ({ source, ok, error, count })),
    added: merged.added,
    total: merged.total,
  };
}

/* ---------------- Tool implementations ---------------- */

async function checkCapabilities() {
  const [ollamaUp, comfy] = await Promise.all([
    pingOllama(),
    probeComfy(),
  ]);
  const s = socialAuthStatus();
  const llm = llmProviderInfo();
  return {
    llm: {
      provider: llm.provider,
      model: llm.model,
      reachable: ollamaUp,
    },
    comfyUI: {
      // `reachable` keeps its original meaning for existing consumers: the
      // service answers. `gpuReady` is the one that says whether it can
      // actually render - a wedged CUDA context leaves reachable:true.
      reachable: comfy.alive,
      gpuReady: comfy.gpuOk,
      url: CONFIG.comfyUrl,
      imageCheckpoint: CONFIG.imageCkpt,
      videoCheckpoint: CONFIG.videoCkpt,
      videoVae: CONFIG.videoVae,
      audioCheckpoint: CONFIG.audioCkpt,
    },
    voiceover: { provider: ttsProvider(), voice: ttsVoice(), available: kokoroReady() || !!(CONFIG.fishApiKey && CONFIG.fishVoice) },
    social: {
      facebookPage: Boolean(CONFIG.fbPageToken) || s.connected?.facebook,
      pageId: CONFIG.fbPageId || s.accounts?.facebook?.pageId || '',
      instagram: Boolean(CONFIG.instagramAccountId),
      messenger: s.connected?.messenger,
      whatsapp: s.connected?.whatsapp,
      x: s.connected?.x,
    },
    pipeline: {
      scheduled: readSchedule().filter((x) => x.status === 'pending').length,
      published: (() => {
        // FIXED 2026-10-02: read the deployment bundle while publisher.js wrote
        // to dataFile(). Different directories on Vercel, so this counter read a
        // frozen seed and reported 0 published posts no matter how many went out.
        return readPublishedPosts().length;
      })(),
    },
  };
}

async function generateIdeas({ topic, audience = '', count = 5 }) {
  const primary = getPrimaryDomain();
  const sys =
    `You are the senior marketing manager at ${primary} (UK custom gaming & productivity PC builder). You brainstorm concrete, launchable marketing ideas. Output a numbered list of exactly ${count} ideas. Each item: a punchy idea title, one-line why-it-works, and the channel(s) it suits (social/gmail/shop/ads/blog/lead-gen). Use UK English. Benchmark value: beat scan.co.uk / overclockers.co.uk / CyberPowerPC UK / PC Specialist on price-to-performance. ${NO_SPEC_HALLUCINATION}`;
  const prompt = `Topic/angle: ${topic}${audience ? `\nTarget audience: ${audience}` : ''}`;
  return { text: await llmWrite(sys, prompt) };
}

async function generatePost({ topic, platform = 'facebook', type = 'social', tone = '' }) {
  const primary = getPrimaryDomain();
  const guide = PLATFORM_GUIDES[platform] || PLATFORM_GUIDES.facebook;
  const prodCtx = productionContext();
  const sys =
    `You are the senior marketing manager at ${primary}, a UK custom gaming PC builder. You write ready-to-post copy in UK English (optimised, customised, £ prices), tuned to price-to-performance value, hand-built & tested PCs, free build/testing, 2-year warranty. Match the brand voice unless the request clearly needs another. ${NO_SPEC_HALLUCINATION}${prodCtx}
Match the tone, structure and quality standard of the previous advert samples.`;
  const prompt =
    `Write one ${type} post for ${platform}. Placement guide: ${guide}${tone ? ` Tone: ${tone}.` : ''}\nTopic: ${topic}\nOutput only the post copy (with hashtags where relevant), nothing else.`;
  const text = await llmWrite(sys, prompt);
  const placeholderMatch = text.match(/\(insert[^)]*\)/gi);
  if (placeholderMatch) throw new Error(`Generated post contains unresolved placeholders: ${placeholderMatch.join(', ')}. Supply the missing values (price/GPU model) and retry.`);
  const proof = await proofMarketing({ content: text, useLLM: true });
  return { text, platform, topic, brandProof: { score: proof.score, passed: proof.passed, issues: (proof.issues || []).slice(0, 3) } };
}

const IMAGE_NEGATIVE =
  'blurry, low quality, low resolution, distorted, deformed, bad anatomy, watermark, jpeg artifacts, ' +
  'text, words, letters, numbers, prices, captions, subtitles, labels, signage, website url, brand name, typography, writing, ' +
  'people, hands, 3d render, cgi, illustration, cartoon, anime, futuristic, sci-fi, cyberpunk, hologram, ' +
  'fake hardware, invented components, impossible pc case, fantasy builds, glowing beams, neon tubes, ' +
  'concept art, digital painting, wireframe, blueprint, surreal, fantasy, holographic, abstract render, ' +
  'fictional design, neon glow effects, unrealistic lighting, ghost components, imaginary model names';

function fallbackImagePrompt(post, topic) {
  const t = String(topic || '').replace(/\[object\s+Object\]/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 90);
  const theme = String(post || '').replace(/#\w+/g, ' ').replace(/\[object\s+Object\]/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 90);
  return `Photorealistic photograph of a complete hand-built custom gaming PC with a tempered-glass side panel angled to clearly show the internal components - graphics card, motherboard, RAM sticks and CPU cooler all visible inside the case. Clean desk in a home office, tidy cable management, natural studio lighting, product photography, shallow depth of field${t ? `, theme: ${t}` : ''}${theme ? `, idea: ${theme}` : ''}. No text, no words, no letters, no numbers, no logos, no watermark, no people.`;
}

function fallbackVideoPrompt(topic) {
  const t = String(topic || '').replace(/\[object\s+Object\]/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 90);
  return `Slow cinematic camera pan across a complete hand-built custom gaming PC with a tempered-glass side panel angled so the internal components - graphics card, motherboard, RAM and CPU cooler - stay clearly visible through the glass as the camera moves. Clean desk${t ? `, theme: ${t}` : ''}. Real components, natural lighting, professional product footage, subtle motion. No text, no words, no letters, no numbers, no watermark, no people.`;
}

// Known case families + model tokens used to spot "build this specific case"
// topics so the image generator can source a REAL photo of that case built up
// (img2img refine) instead of hallucinating a generic interior.
const CASE_BRAND_TOKENS = [
  ['Fractal Design North', /fractal[\s_]?(design)?[\s_]?north/i],
  ['Fractal Design Meshify 2', /(meshify[\s_]?2|fractal.*meshify)/i],
  ['Fractal Design Torrent', /fractal[\s_]?(design)?[\s_]?torrent/i],
  ['Fractal Design Pop Air', /fractal.*pop[\s_-]?air/i],
  ['NZXT H9 Flow', /nzxt[\s_]?h9/i],
  ['NZXT H7 Flow', /nzxt[\s_]?h7/i],
  ['NZXT H5 Flow', /nzxt[\s_]?h5/i],
  ['NZXT H6 Flow', /nzxt[\s_]?h6/i],
  ['Corsair 5000D Airflow', /corsair[\s_]?5000d/i],
  ['Corsair 4000D Airflow', /corsair[\s_]?4000d/i],
  ['Corsair 3000D Airflow', /corsair[\s_]?3000d/i],
  ['Lian Li O11 Dynamic', /lian[\s_-]?li[\s_]?o11/i],
  ['Lian Li O11 Vision', /lian[\s_-]?li.*vision/i],
  ['Lian Li Lancool 216', /lian.*lancool[\s_]?216/i],
  ['Phanteks Eclipse G400A', /phanteks.*(g400a|p400a|g500a)/i],
  ['Phanteks NV7', /phanteks[\s_]?nv7/i],
  ['DeepCool CH560', /deepcool[\s_]?(ch560|ch510)/i],
  ['Cooler Master MasterBox NR200', /nr200/i],
  ['Cooler Master MasterBox 520', /cooler[\s_-]?master.*(520|600|q500l)/i],
  ['be quiet! Pure Base 500DX', /be[\s_]?quiet.*(500dx|600|pure[\s_]?base)/i],
  ['Antec NX416', /antec.*(nx416|nx410|nx500)/i],
  ['Montech AIR 903', /montech.*(air[\s_]?903|air[\s_]?100)/i],
  ['Thermaltake Tower 300', /thermaltake.*tower[\s_]?300/i],
  ['Silverstone RL08', /silverstone.*(rl08|ft05|rv03)/i],
];

function detectCaseModel(text) {
  const t = String(text || '');
  for (const [model, re] of CASE_BRAND_TOKENS) {
    if (re.test(t)) return model;
  }
  const brand = t.match(/\b(fractal|nzxt|corsair|lian[\s_-]?li|phanteks|deepcool|cooler[\s_-]?master|be[\s_]?quiet|antec|montech|thermaltake|silverstone)\b/i);
  if (brand && /\b(case|build|rig|meshify|north|torrent|4000d|5000d|o11|h9|h7|\d{3,4}|flow|dynamic)\b/i.test(t)) {
    const b = brand[1].replace(/\s+/g, ' ').replace(/\s?li/i, ' Li').trim().split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    return `${b} case`.trim();
  }
  return '';
}

const IMAGE_REQUIRING_PLATFORMS = ['facebook', 'facebook-page', 'facebook-group', 'instagram'];

// Pull the most likely component model out of a topic/caption so the parts DB
// can supply a real product image. Returns {part, category} or null.
const PART_PATTERNS = [
  [/rtx\s?\d{3,4}\s?(ti|super)?\b/i, 'gpu'],
  [/rx\s?\d{3,4}\s?(xt)?\b|radeon/i, 'gpu'],
  [/ryzen\s?\d(?:u)?\d{2,4}x?\d?\b/i, 'cpu'],
  [/core\s?i[3579]\s?-\d{4,5}[a-z]*\b/i, 'cpu'],
  [/intel\s?core\b/i, 'cpu'],
  [/kraken\s?elite|hydro(?:shift|bulk)?\s?\d?|panorama|glacier\s?one|wonder\s?vision|nllc|h\d+[0-4]0[0-9]i?b?\b/i, 'cooler'],
  [/ddr[45]\b/i, 'ram'],
  [/silent\s?base|mood\b|meshify|torrent|nulls?|[a-z]+\d{3,4}\s?argb/i, 'case'],
];
function detectPartModel(text) {
  const t = String(text || '');
  for (const [re, category] of PART_PATTERNS) {
    const m = t.match(re);
    if (m && m[0] && m[0].length > 2) return { part: m[0], category };
  }
  return null;
}

async function deriveImagePrompts(posts, topic) {
  try {
    const raw = await llmWrite(
      `You write concise image-generation prompts (for a FLUX text-to-image model) for a UK custom gaming PC retailer's social media posts. HARD RULES: (1) Describe ONLY a photo-realistic, real-world photographed COMPLETE gaming PC build — the tempered-glass side panel must be angled so the internal components (graphics card, motherboard, RAM and CPU cooler) are clearly visible inside the case. Generic builds with real hardware that exists on the market. NEVER invent a specific component model, brand, GPU model number, CPU name, case name, RAM amount or price — no numbers at all. (2) The image must contain NO text, words, letters, numbers, prices, logos, watermarks or people anywhere. (3) No futuristic, fantasy, sci-fi, CGI or exaggerated elements — no glowing tubes, no neon everywhere, no impossible components. (4) Keep it to 20-30 words: a complete custom gaming PC build with its internal components visible through the glass side panel, tidy desk, natural lighting, matching the post's angle. For each post return ONLY a JSON array of exactly this many prompt strings.`,
      `Posts:\n${posts.map((p, i) => `${i + 1}. ${String(p).slice(0, 300)}`).join('\n')}\nTopic: ${topic}\n\nOutput ONLY a JSON array of exactly ${posts.length} prompt strings.`,
      true
    );
    const arr = extractJson(raw);
    if (Array.isArray(arr) && arr.length) {
      return posts.map((_, i) => {
        const cleaned = cleanPromptFromModel(arr[i]);
        return cleaned || fallbackImagePrompt(posts[i], topic);
      });
    }
  } catch {}
  return posts.map((p) => fallbackImagePrompt(p, topic));
}

async function generatePostMedia({ message, topic, media, imagePrompt, caseName = '' }) {
  if (media === 'video') {
    const res = await createVideo({ prompt: fallbackVideoPrompt(topic), duration: 5, size: '832x480' });
    return { videoUrl: res.asset.url };
  }
  const res = await createImage({ prompt: imagePrompt || fallbackImagePrompt(message, topic), style: 'landscape', negative: IMAGE_NEGATIVE, caseName });
  return { imageUrl: res.asset.url };
}

// Dual-gate brand proof for UGC posts. The deterministic heuristic (token rule
// matcher) has an 80 bar but is structurally brittle: a single DON'T-list token
// costs ~3 of 8 weights, capping any content at ~63% — genuinely on-brand copy
// can never pass. So the pass rule is OR-based: strict heuristic 80+ wins; or a
// heuristic 50+ backed by a STRONG LLM verdict (75+) also wins. The LLM judge is
// now reliable (Gemini, JSON-safe, thinking off) so its 75+ verdict is trusted.
// Weak content (LLM < 75) still fails here, and every post still runs the hard
// quality gate (gateProduction, GENIE_PASS 85) at publish time.
async function campaignProof({ content, reference = brandProofContext() }) {
  const llm = await proofMarketing({ content, reference, useLLM: true });
  const heuristic = scoreBrandCompliance(content);
  const passed = (heuristic.score >= 80 && llm.score >= 60) || (heuristic.score >= 50 && llm.score >= 75);
  return {
    score: llm.score,
    passed,
    issues: Array.isArray(llm.issues) ? llm.issues : [],
    recommendations: Array.isArray(llm.recommendations) ? llm.recommendations : [],
    heuristicScore: heuristic.score,
    heuristicChecks: heuristic.checks,
    method: passed
      ? heuristic.score >= 80 ? 'heuristic-gate >= 80' : 'llm-verdict >= 75 + heuristic >= 50'
      : 'heuristic-gate + llm-floor',
  };
}

// Group LLM output into discrete posts. Models are told to start each post with
// "POST:" — use that prefix as the hard post delimiter and APPEND continuation
// lines to the current post, so multi-line captions (hook, blank line, body,
// hashtags) never fragment into standalone micro-posts.
//  - A line starting with POST: (after trimming) begins a new post.
//  - Purely-hashtag lines merge onto the preceding post (dropped if leading).
//  - Any other non-POST line continues the current post (a caption body).
//  - Fallback: if NO POST: prefix appears anywhere, split per line as before
//    (legacy single-line outputs still parse correctly).
//
// PREAMBLE FIX 2026-10-11. Measured on the live queue: three "marketing" drafts
// queued at 13:28 whose entire body was model chatter - "Here are the revised
// social media posts for Facebook and Instagram..." and "---". The cause was
// the branch below: with a POST: prefix present ANYWHERE in the output, a
// leading non-POST line fell through to pushLine() and became post #1, because
// `hasPrefix && posts.length` is false while posts is still empty. The Boss was
// then offered, as a ready-to-approve caption, the model's description of the
// task instead of a post. Anything before the first POST: marker is now
// discarded, and the legacy no-prefix fallback is untouched.
function mergePostLines(rawLines, maxCount) {
  const posts = [];
  const wroteSome = lines => lines.some((l) => /^POST:\s*/i.test(l));
  const hasPrefix = wroteSome(rawLines);
  let seenPost = false;
  const pushLine = (line) => {
    if (!line) return;
    if (!line.replace(/#[\w']+/g, '').trim()) {
      if (posts.length) posts[posts.length - 1] += ` ${line}`;
      return;
    }
    posts.push(line);
  };
  for (const raw of rawLines) {
    const isPostLine = /^POST:\s*/i.test(raw);
    const line = raw.replace(/^POST:\s*/i, '').trim();
    if (!line) continue;
    // Explicit post delimiter (only meaningful when prefixes are in use).
    if (hasPrefix && isPostLine) {
      seenPost = true;
      // Quota reached on POSTS: stop at the NEXT delimiter, but never break on
      // the delimiter of the final post — its continuation lines must still
      // append so the last caption isn't truncated.
      if (posts.length >= maxCount) break;
      pushLine(line);
      continue;
    }
    // Model chatter before the first POST: marker. Never a caption.
    if (hasPrefix && !seenPost) continue;
    if (hasPrefix && posts.length) {
      // Continuation line — append to the caption being built (don't create
      // a fragment; but keep punchy single-line output compact).
      posts[posts.length - 1] += ` ${line}`;
    } else {
      pushLine(line);
      if (posts.length >= maxCount) break;
    }
  }
  // maxCount caps the number of POSTS accepted; continuations always append.
  return posts.slice(0, maxCount);
}

// Backwards-compatible wrapper used by callers & the strict re-generation path.
function mergeHashtagLines(lines, maxCount) {
  return mergePostLines(lines, maxCount);
}

/**
 * A queued draft is read by the Boss as "ready to approve and post to
 * customers". Model chatter is not a caption, and it must never reach that
 * queue — a rejected draft wastes the Boss's time, but an approved one puts
 * "Here are the revised social media posts for Facebook and Instagram" on the
 * business's Facebook page.
 *
 * MEASURED 2026-10-11 on the live queue: three drafts whose entire body was
 * task chatter ("Here are the revised social media posts...", "---", and a
 * "* **Layout:** Split screen or carousel..." brief). mergePostLines is fixed
 * for the preamble case, but this guard is deliberately independent of the
 * parser so a future parsing change cannot quietly reopen the hole.
 *
 * A 5-run sample with the parser fix in place returned clean captions 5/5, so
 * this is a safety net rather than the primary fix. It must therefore NOT be
 * the thing that empties the Boss's queue: when the whole batch is rejected the
 * generator retries once with an explicit output-format instruction, and only
 * fails if that retry is unusable too.
 */
function looksLikeCaption(text) {
  const s = String(text || '').trim();
  if (s.length < 40) return false;
  if (/^(here (are|is)|here'?s |sure\b|certainly|absolutely|below are|following (are|is)|these (posts?|captions?)|i(?:'|’)?ll\b|of course)/i.test(s)) return false;
  // Labelled layout/brief blocks ("* **Layout:** ...", "**Platform:** ...").
  if (/(^|\n)\s*[*_-]?\s*\*\*(layout|platform|caption|post|visual|hashtags?|cta)\b/i.test(s)) return false;
  // MEASURED 2026-10-11: a surviving draft began "### 🟣 Post 1: Facebook (Community &
  // Trust Focus)" — the model ignored "no labels" and emitted a markdown report
  // structure. A caption that opens with a heading is a formatted brief, not a
  // publishable caption, so headings and "Post N:" labels reject too.
  if (/^#{1,6}\s/.test(s)) return false;
  if (/^(post\s*\d|platform|caption|facebook|instagram|version)\s*[:\-–]/i.test(s)) return false;
  return true;
}

function separateCaptions(posts) {
  const kept = [];
  const rejected = [];
  for (const p of posts) {
    if (looksLikeCaption(p)) kept.push(p);
    else rejected.push(String(p || '').trim().slice(0, 120));
  }
  return { kept, rejected };
}

// Boss mandate 2026-09-23 + 2026-09-26: marketing visuals are MANUALLY-SUPPLIED
// and MANUALLY-APPROVED. AI-generated marketing visuals are banned until the
// Boss supplies a manual batch (public/media/approved). From 2026-09-26 the
// workflow is: draft the text, notify the Boss, and the Boss creates/selects the
// image before anything publishes (boss-inbox approval). Only AUTO-AUTHORIZED
// kinds (creator reposts w/ mentions, PCTG Optimizer, AI PcBuilder, Crimson OS
// adverts) and the AI-builder storefront lane (allowAiMedia) auto-publish.
export function approvedMediaPool() {
  const dir = path.join(process.cwd(), CONFIG.approvedMediaDir || 'public/media/approved');
  try {
    return fs.readdirSync(dir)
      .filter((f) => /\.(png|jpe?g|webp|gif|mp4|webm)$/i.test(f))
      .slice(0, 50)
      .map((f) => `${CONFIG.approvedMediaDir || 'public/media/approved'}/${f}`.replace(/\\/g, '/'));
  } catch {
    return [];
  }
}

// Returns 'ai' (auto-authorised AI generation ok), 'pool' (attach Boss-approved
// manual media), or 'draft' (queue for Boss image approval — no auto-publish).
function marketingMediaMode(kind = '', allowAiMedia = false, pool = []) {
  if (allowAiMedia) return 'ai';           // AI-builder storefront lane (explicit opt-in)
  if (isAutoAuthorized(kind)) return 'ai'; // creator reposts + software adverts
  if (pool.length) return 'pool';          // Boss-approved manual media available
  return 'draft';                          // queue for Boss image approval
}

export async function createPostsAndSchedule({ topic, count = 3, platforms = ['facebook', 'instagram'], startAt = '', start = '', spacingHours = 24, media = 'image', kind = '', allowAiMedia = false, specs = '', draftOnly = false }) {
  // The queue is durable. Prime before reading it and flush after writing, or the
  // posts are scheduled into a /tmp copy and lost on the next cold start while
  // the response says "Scheduled N posts".
  await primeSchedule();
  const primary = getPrimaryDomain();
  const n = Math.max(1, Math.min(Number(count) || 3, 10));
  const platList = (Array.isArray(platforms) && platforms.length ? platforms : ['facebook', 'instagram'])
    .map((p) => (typeof p === 'string' ? p : p?.id))
    .filter(Boolean);
  const wantsVideo = String(media).toLowerCase() === 'video';
  const needsMedia = !['none', 'false', 'off'].includes(String(media).toLowerCase());
  const hasMediaPlatform = platList.some((p) => IMAGE_REQUIRING_PLATFORMS.includes(p));
  const approvedPool = needsMedia && hasMediaPlatform ? approvedMediaPool() : [];
  const mediaMode = draftOnly ? 'draft' : marketingMediaMode(kind, allowAiMedia, approvedPool);
  if (mediaMode === 'pool') media = 'manual';
  const brandProof = brandProofContext();
  const prodCtx = productionContext();
  const sys =
    `You are the senior marketing manager at ${primary} (UK custom gaming PC builder). Write ${n} distinct social posts about the given topic, each on its own line starting with "POST:". Make them varied angles (hook, spec/benchmark, deal/value, story/behind-the-scenes, testimonial, educational). UK English, £ prices only if supplied, each post a complete caption with 2-4 relevant hashtags, one clear CTA to ${primary}. Mention the brand's real differentiators: hand-built & tested, free build/testing, 2-year warranty. ${NO_SPEC_HALLUCINATION} No labels besides the "POST:" prefix. These are built-to-order PCs: do not claim ready-to-ship availability, stock, delivery dates or dispatch speed unless explicitly supplied as verified facts.
${brandProof}${prodCtx}
Follow the brand voice, DO list and avoid the DON'T list strictly. Match the tone, structure and quality standard of previous advert samples.
SPEC GROUNDING (MANDATORY — a strict reviewer rejects vague overselling): if the topic contains a REAL SPEC ANCHOR (a verified "£X all-in — CPU + GPU" line), EVERY post MUST quote that exact named spec and price verbatim (e.g. "£971.95 all-in — Intel Core Ultra 5 225F + Asus DUAL OC") instead of vague praise. Never write "killer setup", "great value", "high performance" or "top-of-the-line" WITHOUT naming the exact CPU+GPU+price in the same post. One concrete verified number beats three superlatives. NOTE (2026-09-27 boss review): the old £1,416.88/RTX 3060 anchor was RETIRED as OVERPRICED — never quote it; use the current engine floor from builderFloorAnchor.
SCORING-RUBRIC REMINDER (a strict reviewer will score you 85+ only when EVERY post): (1) is written in an ENTHUSIASTIC, energetic, no-nonsense UK-mate tone - punchy hooks, active verbs, "we'll", contractions; (2) names concrete brand USPs - custom builds, high-performance components, honest competitive pricing, free build/testing, 2-year warranty; (3) names the EXACT verified CPU+GPU+£price from the REAL SPEC ANCHOR when one is present (never vague overselling); (4) includes an unmistakable promotional CTA with a real offer/angle (e.g. "send us your budget", "message for a free quote", "grab a ready-to-ship build before stock goes") and a pctechguyonline.com link. Never dry wording, never vague "visit us online".`;
  const out = await llmWrite(sys, `Topic: ${topic}\nPlatforms: ${platList.join(', ')}`);
  const rawLines = out.split(/\r?\n/).map((l) => l.trim());
  // The LLM frequently breaks a caption's trailing hashtags onto their own line,
  // which the splitter would otherwise promote into an empty hashtag-only post.
  // Merge hashtag-only lines into the preceding post; drop them if leading.
  const rawPosts = mergePostLines(rawLines, n);
  if (!rawPosts.length) throw new Error('No usable posts were generated.');
  // Never queue model chatter as a Boss-approvable caption (see looksLikeCaption).
  let firstPass = separateCaptions(rawPosts);
  let posts = firstPass.kept;
  if (!posts.length) {
    // Retry once with the format spelled out. Measured 2026-10-11: the chatter is
    // intermittent (5/5 clean on a repeat sample), so a single chatty generation
    // must not leave the Boss with an empty queue — but it must also not quietly
    // queue the chatter.
    console.warn(`[genie] whole batch rejected as model chatter (${firstPass.rejected.length}); retrying once with an explicit format instruction.`);
    const formatRetry = await llmWrite(
      `${sys}\n\nOUTPUT FORMAT (the last attempt was rejected because it returned a preamble or a labelled report instead of captions): output ONLY ${n} lines. Each line starts with "POST:" followed immediately by the finished caption text. No headings, no markdown, no "Post 1:" labels, no commentary before or between the posts, no closing summary.`,
      `Topic: ${topic}\nPlatforms: ${platList.join(', ')}`
    );
    firstPass = separateCaptions(mergePostLines(formatRetry.split(/\r?\n/).map((l) => l.trim()), n));
    posts = firstPass.kept;
    if (!posts.length) {
      throw new Error(
        `The generator returned no real captions on either attempt (${firstPass.rejected.length} rejected as model chatter/too short/structured report). Nothing was queued. Rejected samples: ${firstPass.rejected.slice(0, 3).map((r) => `"${r}"`).join(' || ') || 'n/a'}`
      );
    }
  }
  if (firstPass.rejected.length) {
    console.warn(`[genie] dropped ${firstPass.rejected.length} non-caption draft(s): ${firstPass.rejected.join(' | ').slice(0, 300)}`);
  }

  // Brand-proof all posts before scheduling (deterministic heuristic hard gate + LLM floor)
  const proofReference = `${brandProof}\nCURRENT SUPPLIED PRODUCT FACTS (use these as evidence; do not reject a supplied model merely because it is unfamiliar):\n${specs}\n${topic}\nFlag any contradiction or unsupported addition in the caption.`;
  const proof = await campaignProof({ content: posts.join('\n\n'), reference: proofReference });
  if (!proof.passed) {
    // Re-inject stricter brand constraints and regenerate
    const strictSys = `${sys}\n\nIMPORTANT: The previous draft FAILED brand proofing (heuristic ${proof.heuristicScore}/80, LLM ${proof.score}/75). Issues: ${(proof.issues || []).slice(0, 5).join('; ')}. Recomply STRICTLY with the brand voice, DO list and avoid all DON'T items. Previous ad scripts show this is how the brand speaks. Revise and try again.`;
    const strictOut = await llmWrite(strictSys, `Topic: ${topic}\nPlatforms: ${platList.join(', ')}\nYou MUST pass brand proofing. Score 85+.`);
    const strictRaw = mergePostLines(strictOut.split(/\r?\n/).map((l) => l.trim()), n);
    // The retry is a fresh generation, so it needs the same chatter guard —
    // otherwise a chatty model just routes around the fix.
    const strictPass = separateCaptions(strictRaw);
    const strictPosts = strictPass.kept;
    if (strictPosts.length) posts.splice(0, posts.length, ...strictPosts);
    if (strictPass.rejected.length) {
      console.warn(`[genie] strict retry dropped ${strictPass.rejected.length} non-caption draft(s): ${strictPass.rejected.join(' | ').slice(0, 300)}`);
    }
    // Verify the regenerated batch actually passes — never schedule sub-standard copy.
    const reProof = await campaignProof({ content: posts.join('\n\n'), reference: proofReference });
    if (!reProof.passed) throw new Error(`Posts failed brand proofing twice (heuristic ${proof.heuristicScore}/${reProof.heuristicScore} vs 80 gate, LLM ${proof.score}/${reProof.score} vs 60 floor) and were not scheduled. First-round issues: ${(proof.issues || []).slice(0, 6).join(' | ') || 'none listed'}. Second-round issues: ${(reProof.issues || []).slice(0, 6).join(' | ') || 'none listed'}.`);
  }

  // Final placeholder sweep — the hallucination guard emits "(insert ...)" when a
  // required price/GPU wasn't supplied. Such posts must never reach the schedule.
  const placeholders = posts.map((p, i) => ({ i, m: p.match(/\(insert[^)]*\)/gi) })).filter((r) => r.m);
  if (placeholders.length) {
    throw new Error(`Generated posts ${placeholders.map((r) => r.i + 1).join(', ')} contain unresolved placeholders (${placeholders[0].m.join(' & ')}). Provide the missing values and retry — nothing was scheduled.`);
  }

  const imagePrompts = needsMedia && hasMediaPlatform && media !== 'manual' ? await deriveImagePrompts(posts, topic) : [];
  const caseModel = detectCaseModel(topic);

  const list = readSchedule();
  const base = resolveStartDate(startAt, start);
  // Boss-approval workflow (mandate 2026-09-26): when the target platforms
  // require media but no Boss-approved manual pool/auto-authorised lane exists,
  // queue the finished copy for Boss image approval instead of scheduling.
  if (draftOnly || (needsMedia && hasMediaPlatform && mediaMode === 'draft')) {
    await primeInbox();
    const drafts = posts.map((p, i) =>
      queueDraft({
        kind,
        topic,
        message: p,
        platforms: platList.slice(),
        scheduledAt: new Date(base.getTime() + i * (Number(spacingHours) || 24) * 3600000).toISOString(),
        note: 'Auto-drafted marketing copy awaiting your image — create/select an image, then approve to schedule.',
        specs,
      })
    );
    const draftSave = await flushInbox();
    if (draftSave?.ok === false) throw new Error(`Marketing draft save failed: ${draftSave.error || 'durable storage unavailable'}`);
    return {
      drafted: true,
      text: `Drafted ${drafts.length} marketing post(s) for ${platList.join(', ')} — they are waiting in the Owner Portal → Marketing Drafts. Open Owner Portal, review/edit the copy, attach/select the image you created for each, then Approve & auto-post and they publish on schedule. No AI visual was generated.`,
      drafts: drafts.map((d) => ({ id: d.id, message: d.message, scheduledAt: d.scheduledAt, platforms: d.platforms, specs: d.specs || specs })),
    };
  }

  const created = [];
  const mediaNotes = [];
  for (let i = 0; i < posts.length; i++) {
    const id = `sched-${Date.now()}-${i}`;
    const scheduledFor = new Date(base.getTime() + i * (Number(spacingHours) || 24) * 3600000).toISOString();
    const entry = {
      id,
      message: posts[i],
      imageUrl: '',
      videoUrl: '',
      mediaError: '',
      platforms: platList.slice(),
      scheduledFor,
      status: 'pending',
      createdAt: new Date().toISOString(),
      error: '',
      platformResults: null,
    };
    if (needsMedia && hasMediaPlatform) {
      try {
        if (media === 'manual' && approvedPool.length) {
          // Boss-approved real-world media only — pick a matching file type from
          // the approved pool (video batch prefers videos, image batch images),
          // round-robin. Never auto-generate AI visuals for marketing (#14).
          const vids = approvedPool.filter((f) => /\.(mp4|webm|gif)$/i.test(f));
          const imgs = approvedPool.filter((f) => !/\.(mp4|webm|gif)$/i.test(f));
          const pool = wantsVideo && vids.length ? vids : imgs.length ? imgs : approvedPool;
          const file = pool[i % pool.length];
          if (/\.(mp4|webm)$/i.test(file)) entry.videoUrl = file;
          else entry.imageUrl = file;
        } else {
          const m = await generatePostMedia({ message: posts[i], topic, media: wantsVideo ? 'video' : 'image', imagePrompt: imagePrompts[i], caseName: caseModel });
          if (m.videoUrl) entry.videoUrl = m.videoUrl;
          if (m.imageUrl) entry.imageUrl = m.imageUrl;
        }
      } catch (err) {
        entry.mediaError = String(err?.message || err);
        mediaNotes.push(`post ${i + 1}: ${entry.mediaError}`);
      }
    }
    list.push(entry);
    created.push({ id, scheduledFor, message: posts[i], imageUrl: entry.imageUrl, videoUrl: entry.videoUrl, mediaError: entry.mediaError });
  }
  writeSchedule(list);
  const queuePersisted = await flushSchedule();
  const mediaLine = needsMedia
    ? (media === 'manual' && approvedPool.length)
      ? 'Each uses a Boss-approved real-world visual from the manual pool (no AI generation — mandate #14).'
      : wantsVideo
        ? 'Each has an AI-generated promo video attached (Instagram receives it as a Reel).'
        : 'Each has an AI-generated image attached so Facebook and Instagram posts show relevant visuals.'
    : '';
  const note = mediaNotes.length ? ` ${mediaNotes.length} post(s) could not attach media: ${mediaNotes.join('; ')}` : '';
  return {
    text: `Scheduled ${created.length} posts for ${platList.join(', ')} starting ${formatWhen(created[0].scheduledFor)}, spaced every ${spacingHours || 24}h. ${mediaLine}${note}`,
    scheduled: created,
    persisted: queuePersisted,
  };
}

async function createImage({ prompt, style = 'photo', size = '', ckpt = '', negative, caseName = '', reference = null, part = '', categoryHint = '', parts = null, scene = '', noRef = false }) {
  const dims = { landscape: '1216x832', portrait: '832x1216', square: '1024x1024' };
  const resolved = size || dims[String(style).toLowerCase()] || '1024x1024';
  // SDXL photoreal checkpoints (RealVisXL, JuggernautXL, ...) need the SD
  // workflow (28-step dpmpp_2m/karras); Flux-compatible checkpoints use the
  // fast Flux workflow. Auto-detect from the resolved checkpoint name.
  const ckptName = String(ckpt || CONFIG.imageCkpt || '').toLowerCase();
  const isSdxl = /sdxl|realvis|juggernaut|\.sdxl|xl\\d|x\\d/i.test(ckptName);
  const preset = String(style).toLowerCase().startsWith('sd') ? 'sd' : isSdxl ? 'sd' : 'flux';
  // Accuracy: real component/build reference beats a hallucinated interior.
  // Priority: explicit reference → named part (local parts DB product shot)
  // → case model or full parts list (web "build" photo). A local part shot is
  // gentler (0.5 denoise) so the real component keeps its true geometry.
  const partsList = parts && typeof parts === 'object' && Object.keys(parts).length ? parts : null;
  let activePrompt = prompt;
  let refImage = null;
  let partRefDenoise = null;
  // Resolve the reference anchor FIRST (it tells us whether the prompt should
  // demand the case be preserved exactly as photographed).
  if (!noRef && !reference) {
    const partModel = String(part || '').trim();
    if (partModel) {
      const hit = lookupPartImage(partModel, String(categoryHint || '').trim() || '');
      if (hit) refImage = hit.localUrl; // local path; genComfyInline handles file refs via comfy input upload
    } else if (partsList) {
      // Full build visual: anchor on the real case "build" photo when we have
      // a case, otherwise fall back to the strongest visible part (GPU), so the
      // final render keeps true component layout, never an invented tower.
      const caseModel = String(partsList.case || partsList.caseName || caseName || '').trim();
      if (caseModel) {
        const found = await fetchCaseBuildReference(caseModel);
        refImage = found ? found.filename : null;
      }
      if (!refImage && String(partsList.gpu || '').trim()) {
        const hit = lookupPartImage(String(partsList.gpu).trim(), 'gpu');
        if (hit) refImage = hit.localUrl;
      }
      if (!refImage) {
        for (const cat of ['cooler', 'cpu', 'psu', 'motherboard']) {
          if (!String(partsList[cat] || '').trim()) continue;
          const hit = lookupPartImage(String(partsList[cat]).trim(), cat);
          if (hit) { refImage = hit.localUrl; break; }
        }
      }
      // Restyle gently: the anchor is a real photo of this exact build — we
      // want a clean finish, not a re-imagination (higher denoise warps).
      partRefDenoise = 0.5;
    } else {
      const model = String(caseName || '').trim();
      if (model) {
        const found = await fetchCaseBuildReference(model);
        refImage = found ? found.filename : null;
      }
    }
  } else if (reference) {
    refImage = String(reference);
  }
  // Parts-list prompt composition always applies: the raw prompt is usually a
  // spec list ("Ryzen 7 8700F", "HYTE Y70") the image model can't render, so
  // we ground it with the true-to-product description of the listed parts.
  // When the ref IS the real case photo, anchoredCase tells the model to keep
  // the outer shell exactly as photographed and refresh only the interior with
  // generalised realistic parts (motherboard, RAM, cooler) — never swap the case.
  if (partsList) {
    const anchoredCase = !noRef && !!refImage && !String(refImage || '').startsWith('/parts-images/');
    const truePrompt = buildTrueToProductPrompt({ parts: partsList, scene, anchoredCase });
    const creative = String(prompt || '')
      .replace(/\b(cpu|gpu|motherboard|ram|ssd|case|cooler|psu)\b|:[^,|]*\|?/gi, ' ')
      .replace(/\b(using|only|these|parts|create|an?|image|visual|of|finished|pc|with)\b/gi, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    activePrompt = creative && creative.length > 12 ? `${creative}. ${truePrompt}` : truePrompt;
  }
  const res = await genComfyInline({
    mode: 'image',
    kind: 'image',
    prompt: activePrompt,
    preset,
    ckpt: ckpt || null,
    size: resolved,
    negative,
    refImage,
    denoise: partRefDenoise,
    timeoutMs: refImage ? 240000 : 300000,
  });
  return { text: `Image ready (${preset === 'flux' ? 'FLUX' : 'SD'}${refImage ? '+refine' : ''}, ${resolved}).`, asset: { type: 'image', url: res.url, caption: activePrompt } };
}

async function createVideo({ prompt, duration = 4, size = '832x480', ckpt = '' }) {
  const length = Math.max(1, Math.round(Number(duration) || 4) * 8);
  const res = await genComfyInline({
    mode: 'video',
    kind: 'video',
    prompt,
    ckpt: ckpt || null,
    size,
    length,
    timeoutMs: 600000,
  });
  return { text: `Video ready (${size}, ~${duration}s).`, asset: { type: 'video', url: res.url, caption: prompt } };
}

async function createBuildVisual({ parts = {}, prompt = '', scene = '', style = 'landscape', size = '', ckpt = '', noRef = false }) {
  const list = parts && typeof parts === 'object' ? parts : {};
  if (!Object.keys(list).length) {
    return { ok: false, error: 'Pass parts={case, gpu, cpu, cooler, ram, motherboard, psu} with real product names.' };
  }
  const traits = pcbPartRenderTraits();
  const enriched = prompt
    ? `${prompt} ${buildTrueToProductPrompt({ parts: list, traits, scene })}`
    : buildTrueToProductPrompt({ parts: list, traits, scene });
  const grounded = [];
  for (const cat of ['case', 'gpu', 'cpu', 'cooler', 'motherboard', 'psu', 'ram']) {
    const name = String(list[cat] || '').trim();
    if (!name) continue;
    const hit = lookupPartImage(name, cat);
    grounded.push(hit ? `${cat}:"${name}"(image)` : `${cat}:"${name}"(prompt-only)`);
  }
  const res = await createImage({
    prompt: enriched,
    style,
    size,
    ckpt,
    parts: list,
    scene,
    caseName: String(list.case || ''),
    noRef,
  });
  return {
    ok: true,
    ...res,
    parts: grounded,
    mode: noRef ? 'clean-text-to-image' : 'real-build-photo-refine',
    note: noRef
      ? `Build visual rendered from ${grounded.length} part(s) as a clean text-to-image (no reference anchor, nothing warps).`
      : `Build visual rendered from ${grounded.length} part(s). Case build photo used as the real-world reference so component layout is accurate.`,
  };
}

async function createAdVideo(args) {
  const input = {
    prompt: args.topic || args.prompt || '',
    script: args.script || '',
    videoPrompt: args.videoPrompt || args.topic || args.prompt || '',
    music: !!args.music,
    musicPrompt: args.musicPrompt || '',
    musicDuration: Number(args.musicDuration) || 10,
    voice: args.voice || '',
    size: args.size || '832x480',
    length: Number(args.length) || 33,
    steps: Number(args.steps) || 25,
    narrationVolume: args.narrationVolume === undefined || args.narrationVolume === '' ? 1.0 : Number(args.narrationVolume),
    musicVolume: args.musicVolume === undefined || args.musicVolume === '' ? 0.35 : Number(args.musicVolume),
  };
  const job = createAdvertJob();
  runAdvertPipeline(job, input);
  return {
    text: 'Full advert render started in the background: script → video → voiceover → optional music → MP4.',
    job: { id: job.id, kind: 'advert', statusUrl: `/api/advert/status?jobId=${job.id}` },
  };
}

async function generateVoiceover({ text }) {
  if (!text || !String(text).trim()) throw new Error('Text is required.');
  const provider = ttsProvider();
  const ext = provider === 'fish' ? 'mp3' : 'wav';
  const id = crypto.randomBytes(6).toString('hex');
  const filename = `genie-tts-${id}.${ext}`;
  const outPath = path.join(OUT_DIR, filename);
  await synthText(String(text).trim(), { outPath });
  saveAssetMeta(filename, text, { kind: 'audio', provider });
  return { text: 'Voiceover rendered.', asset: { type: 'audio', url: `/generated/${filename}`, caption: text.slice(0, 200) } };
}

async function publishNow({ message, platforms, imageUrl = '', videoUrl = '' }) {
  if (!message || !String(message).trim()) throw new Error('A message is required.');
  const plats = Array.isArray(platforms) ? platforms : String(platforms || '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!plats.length) throw new Error('At least one platform is required.');
  const cleanMsg = String(message).trim();
  const placeholderMatch = cleanMsg.match(/\(insert[^)]*\)/gi);
  if (placeholderMatch) throw new Error(`Post contains unresolved placeholders: ${placeholderMatch.join(', ')}. Fill in all values before publishing.`);
  const normalised = plats.map((p) => (p === 'facebook') ? 'facebook-page' : p);
  const gate = await gateProduction({ content: cleanMsg, media: { imageUrl: String(imageUrl || ''), videoUrl: String(videoUrl || '') }, platforms: normalised });
  if (!gate.passed) throw new Error(`Quality gate blocked this post: ${gate.summary}`);
  const results = await publishPost({ message: cleanMsg, imageUrl: String(imageUrl || ''), videoUrl: String(videoUrl || ''), platforms: plats, gate: false });
  return { text: 'Publish attempted.', publishResults: results, postedMessage: cleanMsg, qualityGate: { score: gate.score, passed: true, worker: gate.integrity?.score, genie: gate.review?.score } };
}

async function schedulePosts({ posts, platforms = ['facebook', 'instagram'] }) {
  await primeSchedule();
  const list = readSchedule();
  let added = 0;
  let rejected = 0;
  const arr = Array.isArray(posts) ? posts : [{ message: posts, scheduledFor: '' }];
  for (const p of arr) {
    if (!p || !String(p.message || '').trim()) continue;
    const msg = String(p.message).trim();
    const placeholderMatch = msg.match(/\(insert[^)]*\)/gi);
    if (placeholderMatch) { rejected++; continue; }
    const check = await quickIntegrityCheck({ content: msg, media: { imageUrl: String(p.imageUrl || ''), videoUrl: String(p.videoUrl || '') }, platforms });
    if (!check.ok) { rejected++; continue; }
    let at = p.scheduledFor ? new Date(p.scheduledFor) : new Date(Date.now() + 30 * 60000);
    if (Number.isNaN(at.getTime())) at = new Date(Date.now() + 30 * 60000);
    if (at.getTime() <= Date.now()) at = new Date(Date.now() + 5 * 60000);
    const sched = at.toISOString();
    list.push({
      id: `sched-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      message: String(p.message).trim(),
      imageUrl: String(p.imageUrl || ''),
      videoUrl: String(p.videoUrl || ''),
      mediaError: '',
      platforms: Array.isArray(platforms) ? platforms.slice() : [],
      scheduledFor: sched,
      status: 'pending',
      createdAt: new Date().toISOString(),
      error: '',
      platformResults: null,
    });
    added++;
  }
  writeSchedule(list);
  const persisted = await flushSchedule();
  return { text: `Scheduled ${added} posts${rejected ? ` (${rejected} rejected by pre-schedule integrity check)` : ''}.`, scheduled: list.length, persisted };
}

async function findLeads({ query, limit = 10, all = false }) {
  const t = await getSocialToken('facebook');
  const token = t.userToken || t.token;
  const max = Number(limit) || 10;
  if (all || !query) {
    const mine = await fbMyGroups(token, 500);
    const leads = (mine || []).map((g) => ({
      name: g.name || '',
      id: g.id || '',
      privacy: g.privacy || g.membership || '',
      member_count: g.member_count || '',
    }));
    return { text: `Swept your Facebook groups: ${leads.length} groups you belong to (showing up to ${max}).`, leads: leads.slice(0, max), all: leads };
  }
  const groups = await fbSearchGroups(query, token, max);
  const leads = (groups || []).map((g) => ({
    name: g.name || '',
    id: g.id || '',
    privacy: g.privacy || g.membership || '',
  }));
  return { text: `Found ${leads.length} Facebook groups for "${query}".`, leads };
}

async function sendMessage({ channel, to, message }) {
  const msg = String(message || '').trim();
  if (!msg) throw new Error('A message is required.');
  const toId = String(to || '').trim();
  if (!toId) throw new Error('A recipient (channel) id is required.');
  if (channel === 'messenger') {
    const t = await getSocialToken('facebook');
    await messengerSend(t.pageId, toId, msg, t.token);
    return { text: `Messenger message sent to ${toId}.` };
  }
  if (channel === 'whatsapp') {
    const t = await getSocialToken('whatsapp');
    if (!t.token || !t.phoneNumberId) throw new Error('WhatsApp is not configured (needs a phone number ID and a Meta token from the connected Facebook login).');
    await whatsappSend(t.phoneNumberId, toId, msg, t.token);
    return { text: `WhatsApp message sent to ${toId}.` };
  }
  throw new Error(`Unknown channel "${channel}". Use "messenger" or "whatsapp".`);
}

/* ---------------- Catalog & dispatcher ---------------- */

export async function appHealth() {
  const base = `http://127.0.0.1:${process.env.PORT || 3000}`;
  const checks = [];
  /*
   * WHY THE COOKIE EXISTS (measured 2026-10-07).
   *
   * appHealth() reached its own app over loopback with a bare fetch - no session
   * cookie - while AUTH_PASSWORD was set. Every one of the eight endpoints it
   * probes therefore answered 401, and the Boss's health panel reported a stack
   * that was perfectly healthy as eight red failures. The 401s were an artefact
   * of how the monitor called the app, not of the app.
   *
   * A loopback health probe is not a session; it mints a short-lived token from
   * the same AUTH_PASSWORD the proxy already trusts, so this cannot read anything
   * the gate would not otherwise allow. Failing OPEN is not an option: if the
   * password is unset the probe would silently look healthy on a stack that has
   * no auth at all, which is exactly the false-green failure mode that matters.
   */
  let probeCookie = null;
  const password = String(process.env.AUTH_PASSWORD || '');
  if (password) {
    try {
      const { makeToken, SESSION_COOKIE } = await import('./auth');
      const token = await makeToken(Date.now() + 60_000, password);
      probeCookie = `${SESSION_COOKIE}=${token}`;
    } catch {
      probeCookie = null;
    }
  }
  const record = async (name, url) => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: probeCookie ? { cookie: probeCookie, accept: 'application/json' } : { accept: 'application/json' },
      });
      clearTimeout(t);
      checks.push({ name, ok: res.ok, detail: `HTTP ${res.status}` });
    } catch (e) {
      checks.push({ name, ok: false, detail: String(e.message || e).slice(0, 120) });
    }
  };
  const [ollamaUp, comfy] = await Promise.all([
    pingOllama(),
    probeComfy(),
  ]);
  checks.push({ name: 'LLM (Ollama/cloud)', ok: ollamaUp, detail: `${llmProviderInfo().label} · ${llmProviderInfo().model}` });
  // A live ComfyUI with a dead GPU context is NOT a pass, and saying
  // "ComfyUI unreachable" would send the operator to restart a healthy
  // service instead of the fault that actually stopped the render.
  checks.push(comfy.gpuOk
    ? { name: 'ComfyUI', ok: true, detail: `${CONFIG.comfyUrl} · GPU context healthy` }
    : comfy.alive
      ? { name: 'ComfyUI', ok: false, detail: `${CONFIG.comfyUrl} · REACHABLE but the GPU context is broken (CUDA context died - restart the ComfyUI process)` }
      : { name: 'ComfyUI', ok: false, detail: `${CONFIG.comfyUrl} · not reachable` });
  checks.push({ name: 'Voiceover (TTS)', ok: kokoroReady() || !!(CONFIG.fishApiKey && CONFIG.fishVoice), detail: `${ttsProvider()}${ttsProvider() === 'kokoro' ? ` · ${ttsVoice()}` : ''}` });
  const s = socialAuthStatus();
  const c = s.connected || {};
  checks.push({ name: 'Social channels', ok: !!(c.facebook || c.messenger), detail: `fb=${c.facebook ? 'y' : 'n'} ig=${CONFIG.instagramAccountId ? 'y' : 'n'} msgr=${c.messenger ? 'y' : 'n'} wa=${c.whatsapp ? 'y' : 'n'} x=${c.x ? 'y' : 'n'}` });
  const prices = readPrices();
  checks.push({ name: 'Supplier prices', ok: prices.length > 0, detail: `${prices.length} products tracked` });
  const comp = readCompetitorItems();
  checks.push({ name: 'Competitor data', ok: comp.length > 0, detail: `${comp.length} items` });
  const mkt = readMarket();
  checks.push({ name: 'Market pulse', ok: !!(mkt?.brief) || (mkt?.items || []).length > 0, detail: `${(mkt?.items || []).length} items` });
  const raw = readRaw();
  checks.push({ name: 'Knowledge base', ok: raw.length > 0, detail: `${raw.length} entries` });
  checks.push({ name: 'Scheduler', ok: true, detail: `${readSchedule().filter((x) => x.status === 'pending').length} pending` });
  try {
    const { readAutoPilotState } = await import('@/lib/autoPilot');
    const ap = readAutoPilotState();
    let mediaOk = false;
    let mediaDetail = '';
    try {
      const { publicBaseUrl } = await import('@/lib/mediaUrl');
      const probe = await fetch(`${publicBaseUrl()}/api/health`, { signal: AbortSignal.timeout(10000) });
      mediaOk = probe.ok;
      mediaDetail = mediaOk ? `public media base reachable (${publicBaseUrl()})` : `PUBLIC_BASE_URL ${publicBaseUrl()} unreachable — FB/IG media posts will fail. Start ngrok http 3000 on that domain or set PUBLIC_BASE_URL.`;
    } catch {
      mediaDetail = 'PUBLIC_BASE_URL unreachable — FB/IG media posts will fail. Start ngrok http 3000 or set PUBLIC_BASE_URL.';
    }
    checks.push({
      name: 'Auto-pilot',
      ok: String(CONFIG.autoPublishEnabled ?? '1') !== '0' && mediaOk,
      detail: `${(ap.campaigns || 0)} auto-campaigns · ${(ap.publishes || 0)} auto-published · lastRun ${ap.lastRunAt ? `${Math.max(1, Math.round((Date.now() - new Date(ap.lastRunAt).getTime()) / 60000))}m ago` : 'never'}. ${mediaDetail}`,
    });
  } catch {}
  await Promise.all(
    ['/api/health', '/api/schedule', '/api/suppliers/products', '/api/competitor/stats', '/api/market/status', '/api/knowledge/status', '/api/social/status', '/api/models'].map((u) => record('endpoint ' + u, base + u))
  );
  const failed = checks.filter((c2) => !c2.ok);
  return {
    ok: failed.length === 0,
    summary: `${checks.length - failed.length}/${checks.length} checks passing.`,
    checks,
    failed,
  };
}

export async function marketNews({ limit = 15 }) {
  const m = readMarket();
  const items = (m.items || []).slice(0, Number(limit) || 15);
  if (!items.length) return { text: 'No market data pulled yet — run a Market pull first.', items: [] };
  const lines = items.map(
    (i) => `- [${i.source}] ${i.title}${i.price ? ` (${i.price})` : ''}${i.stockNote ? ` — stock note: ${i.stockNote}` : ''}`
  );
  return { text: `Recent market signals (${items.length}):\n${lines.join('\n')}`, items };
}

export function competitorBrief({ limit = 12 }) {
  const items = readCompetitorItems()
    .slice()
    .sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));
  if (!items.length) return { text: 'No competitor data pulled yet — run a Competitor fetch first.', items: [] };
  const eng = (it) => (Number(it.reactions) || 0) + (Number(it.comments) || 0) + (Number(it.shares) || 0);
  const topEng = items.slice().sort((a, b) => eng(b) - eng(a))[0];
  const recent = items.slice(0, Number(limit) || 12).map((it) => ({
    source: it.source,
    title: it.title || '',
    price: it.price || '',
    reactions: it.reactions || 0,
    comments: it.comments || 0,
    shares: it.shares || 0,
    pubDate: it.pubDate || '',
  }));
  const bySource = {};
  for (const it of items) bySource[it.source] = (bySource[it.source] || 0) + 1;
  return {
    text: `Latest competitor activity (${items.length} items tracked, ${Object.keys(bySource).join(', ')}). Top post by engagement: ${topEng?.source} — "${String(topEng?.title || '').slice(0, 90)}" (${eng(topEng)} engagements).`,
    items: recent,
  };
}

async function suggestBuild({ budget = 1500, purpose = '1440p gaming', gpuPref = '', notes = '' }) {
  const primary = getPrimaryDomain();
  const products = readPrices();
  const specRaw = await llmWrite(
    `You are a PC building expert for ${primary} (UK). Propose a balanced custom PC build for the given budget and purpose using current-gen parts. Respond ONLY with a JSON object: {"cpu":"...","gpu":"...","ram":"...","storage":"...","motherboard":"...","psu":"...","case":"...","cooler":"...","estimatedTotalGBP":<number>,"rationale":"one or two sentences on why this config wins on price-to-performance vs scan.co.uk and OCUK"}. Use UK part names and approximate UK street prices. Prefer RTX 50-series / RX 9000 GPUs and Ryzen 9000 / Core Ultra CPUs (2026).`,
    `Budget: £${budget}. Purpose: ${purpose}${gpuPref ? `, GPU preference: ${gpuPref}` : ''}${notes ? `\nExtra: ${notes}` : ''}\nOutput only the JSON.`,
    true
  );
  const spec = extractJson(specRaw);
  if (!spec || !spec.cpu || !spec.gpu) throw new Error('The model did not return a valid build spec.');
  const caption = await llmWrite(
    `You are the senior marketing manager at ${primary} (UK custom gaming PC builder). Write one punchy social caption for the following build. UK English, £, 2-4 hashtags, clear CTA to ${primary}. Only mention facts present in the spec.`,
    `Build: ${JSON.stringify(spec)}\nPurpose: ${purpose}`
  );
  return {
    text: `Suggested ${purpose} build for ~£${budget}: ${spec.cpu} + ${spec.gpu}, ${spec.ram}, ${spec.storage}. Estimated total £${spec.estimatedTotalGBP}. ${spec.rationale || ''}`,
    build: spec,
    caption,
    builderUrl: CONFIG.pcBuilderUrl,
    priceNote: products.length ? `${products.length} supplier prices tracked` : 'Supplier price feeds not loaded yet — run a Suppliers refresh for live pricing.',
  };
}

export async function conversionPlan({ focus = '' }) {
  const leads = leadsSummary();
  const pending = readSchedule().filter((s) => s.status === 'pending').length;
  const mkt = readMarket();
  const marketLine = trendsLine(mkt) || ((mkt?.items || []).length ? `${(mkt.items || []).length} market signals` : 'no market data yet');
  return {
    text: `Leads: ${leads.total} total, ${leads.hotLeads} hot, ${leads.dueFollowups.length} follow-ups due now. Scheduler: ${pending} pending posts. Knowledge: ${readRaw().length} entries. Market: ${marketLine}.${focus ? ` Focus: ${focus}` : ''}`,
    data: { leads, pending, knowledge: readRaw().length, market: marketLine },
  };
}

async function businessScorecard({ horizon = '30 days' } = {}) {
  const leads = leadsSummary();
  const items = readSchedule();
  const prices = readPrices();
  const margin = Number(readMarketingBrain()?.business?.marginTarget || 28);
  const score = {
    pipeline: Math.min(100, Math.round((leads.total / 12) * 100 + (leads.hotLeads * 10))),
    marketing: Math.min(100, Math.round(((items.filter((i) => i.status === 'done').length || 1) / Math.max(items.length || 1, 1)) * 100 + 25)),
    ops: Math.min(100, Math.round((prices.length / 200) * 100 + (items.filter((i) => i.status === 'pending').length * 5))),
    marginHealth: Math.min(100, Math.max(0, Math.round(margin * 3.2))),
  };

  return {
    text: `Business scorecard for ${horizon}: pipeline ${score.pipeline}/100, marketing ${score.marketing}/100, operations ${score.ops}/100, margin health ${score.marginHealth}/100. Leads: ${leads.total} total, ${leads.hotLeads} hot, ${leads.dueFollowups.length} due follow-up. ${items.filter((i) => i.status === 'pending').length} scheduled posts pending and ${prices.length} supplier price rows tracked.`,
    scorecard: score,
    recommendations: [
      'Tighten the sales pipeline by chasing any lead in quoted or follow-up stages within 48 hours.',
      'Increase offer clarity and product proof on the highest performing build angles before spending more on media.',
      'Protect margin by bundling warranty and care upgrades into quote conversations.',
    ],
  };
}

async function supplierScorecard({ category = '', limit = 5 } = {}) {
  const all = readPrices();
  const records = (all || []).map((item) => ({
    name: String(item.name || item.title || item.product || item.part || 'Unknown item').trim(),
    category: String(item.category || item.type || item.group || category || 'general').trim() || 'general',
    supplier: String(item.supplier || item.vendor || 'Unknown supplier').trim(),
    price: Number(item.price || item.cost || item.unitPrice || 0),
    inStock: item.inStock !== false && item.stock !== 'out' && item.stock !== 'outofstock',
  })).filter((item) => item.price > 0 && (!category || item.category.toLowerCase().includes(String(category).toLowerCase())));

  const grouped = {};
  for (const record of records) {
    grouped[record.category] ||= [];
    grouped[record.category].push(record);
  }

  const summary = Object.entries(grouped).map(([key, items]) => {
    const sorted = [...items].sort((a, b) => a.price - b.price);
    const cheapest = sorted[0];
    const bestSupplier = [...sorted].filter((i) => i.inStock).sort((a, b) => a.price - b.price)[0] || cheapest;
    return { category: key, lowestPrice: cheapest?.price || 0, bestSupplier: bestSupplier?.supplier || 'n/a', bestItem: bestSupplier?.name || cheapest?.name || 'n/a' };
  }).slice(0, Number(limit) || 5);

  return {
    text: summary.length ? `Best supplier matches:\n${summary.map((item) => `- ${item.category}: ${item.bestSupplier} (${item.bestItem}) at £${item.lowestPrice.toLocaleString()}`).join('\n')}` : 'No supplier pricing data is loaded yet.',
    summary,
  };
}

async function funnelPlan({ goal = 'increase PC sales and leads' } = {}) {
  const lines = [
    'Top of funnel: publish educational build guides, hot-deal commentary and social proof to build trust and awareness.',
    'Middle of funnel: land visitors on build pages, offer a free consult / quote and capture contact details with clear value.',
    'Bottom of funnel: use urgency, proven price-to-performance and warranty-backed messaging to move leads into quote and purchase.',
    'Retention: capture review + testimonial flow, follow-up on wins and re-engage past buyers with upgrade offers.',
  ];
  return {
    text: `Funnel plan for: ${goal}.\n${lines.join('\n')}`,
    plan: [{ stage: 'Awareness', actions: ['Educational content', 'Hot deals', 'Brand proof'], kpis: ['Reach', 'Saves', 'Profile visits'] }, { stage: 'Consideration', actions: ['Build guides', 'Quote CTA', 'Video proof'], kpis: ['CTR', 'Lead form fill', 'DMs'] }, { stage: 'Conversion', actions: ['Offer + trust + follow-up', 'Clear pricing', 'Warranty proof'], kpis: ['Quote rate', 'Booked calls', 'Revenue'] }, { stage: 'Retention', actions: ['Review capture', 'Repeat buyers', 'Upsell plans'], kpis: ['Repeat revenue', 'Reviews', 'Referrals'] }],
  };
}

async function reviewCapturePlan({ channel = 'email' } = {}) {
  const cadence = channel === 'email' ? 'send a 3-part review sequence: 7 days after delivery, 21 days after install, 45 days after service win.' : 'post a review prompt on the channel where the customer is most active, with a direct CTA to Google or Facebook.';
  return {
    text: `Review capture plan (${channel}): ${cadence} Keep the request short, ask for a specific result, and include a clear photo or build result prompt to improve quality and trust.`,
    steps: ['Ask for a concise review after the first successful build or service', 'Prompt for a before/after result or performance win', 'Link direct to Google review or Facebook page', 'Turn great reviews into social proof and sales collateral'],
  };
}

async function marketingStrategy({ horizon = '4 weeks', goal = '' }) {
  const brain = readMarketingBrain() || {};
  const fw = (brain.frameworks || []).map((f) => f.name).join(', ');
  const led = leadsSummary();
  const pending = readSchedule().filter((s) => s.status === 'pending').length;
  const mkt = readMarket();
  const marketLine = trendsLine(mkt) || ((mkt?.items || []).length ? `${(mkt.items || []).length} market signals` : 'no market data yet');
  const sys =
    `You are the senior marketing manager at ${getPrimaryDomain()} (UK custom gaming & productivity PC builder). ` +
    `Build a concrete, prioritized marketing strategy. Use the frameworks available (${fw || 'AIDA, PAS, FAB, 4P, SMART, funnel'}) and anchor everything to the priorities: P1 sell PCs, P2 PCTG System Optimizer Pro as a paid add-on/value-add, P3 software app store, plus CrimsonCore OS as the paid business suite. ` +
    `Be specific and grounded in the real data given. Never invent sales figures — mark any projection as a projection. ${NO_SPEC_HALLUCINATION}`;
  const prompt =
    `Horizon: ${horizon}. Goal: ${goal || 'grow PC sales and leads'}\n` +
    `LIVE STATE: leads ${led.total} total (${led.hotLeads} hot, ${led.dueFollowups.length} follow-ups due), ${pending} posts pending schedule, ${readRaw().length} knowledge entries, market: ${marketLine}. ` +
    `Output ONLY JSON: {"plan":[{"priority":1,"phase":"<name>","weeks":"<range>","actions":["<specific action>"],"kpis":["<measurable kpi>"]}],"risks":["<risk + mitigation>"],"nextStep":"<single recommended immediate action>"}`;
  const raw = String(await llmWrite(sys, prompt, true));
  const parsed = extractJson(raw);
  if (!parsed || !Array.isArray(parsed.plan)) throw new Error('The model did not return a valid strategy plan.');
  return {
    text: `Strategy for ${horizon}${goal ? ` (goal: ${goal})` : ''}:\n${parsed.plan.map((p) => `P${p.priority}. ${p.phase} (${p.weeks}) — ${p.actions.join('; ')} | KPIs: ${p.kpis.join(', ')}`).join('\n')}\nNext step: ${parsed.nextStep || 'pick the first action and schedule it'}`,
    plan: parsed.plan,
    risks: parsed.risks || [],
    nextStep: parsed.nextStep || '',
  };
}

async function pcpitstopBrief() {
  const health = await appHealth();
  const p = readPcpitstop();
  const st = readState();
  const pending = (st.improvements || []).filter((i) => i.status === 'pending');
  const applied = (st.applied || []).slice(-5);
  const suggestions = [];
  if (health.failed.length) suggestions.push(`Fix failing checks: ${health.failed.map((c) => c.name).join(', ')}`);
  if (!CONFIG.instagramToken) suggestions.push('Connect Instagram in Settings to unlock IG posting + pull IG post history into the knowledgebase.');
  if (!readPrices().length) suggestions.push('Load supplier price feeds (Suppliers → refresh) so builds can quote real GBP prices.');
  if (!readCompetitorItems().length) suggestions.push('Run a Competitor fetch so we can benchmark what is working for rivals.');
  if (!readMarket().items?.length) suggestions.push('Run a Market pull to feed the weekly trend brief.');
  if (!readRaw().length) suggestions.push('Pull the knowledgebase (website, Facebook, Instagram, ad files) so the Genie knows your history.');
  if (!readSchedule().filter((s) => s.status === 'pending').length) suggestions.push('Create a content plan — nothing is scheduled for publishing.');
  if (leadsSummary().total === 0) suggestions.push('Start lead generation: search Facebook groups for buyers and add them to Leads.');
  const report = `PCPitstop proofing report:\n${health.summary}\n${health.failed.length ? 'Issues:\n' + health.failed.map((c) => `- ${c.name}: ${c.detail}`).join('\n') : 'All modules are healthy.'}`;
  return {
    text: `${report}\nLast proofing run: ${st.lastRunAt || 'never'}\nPending improvements: ${pending.length}${pending.length ? ' — ' + pending.map((i) => `"${i.title}" (${i.risk})`).join('; ') : ''}\nAuto-apply mode: ${st.autoApply || 'off'}.${applied.length ? `\nRecently applied: ${applied.map((a) => a.title).join('; ')}` : ''}`,
    proofingChecks: (p?.proofingChecks || []).slice(0, 12),
    suggestions,
    pendingImprovements: pending.map((i) => ({ id: i.id, title: i.title, risk: i.risk, module: i.module })),
    applied,
  };
}

async function modelKnowledge({ query = '' } = {}) {
  const matches = searchModels(query);
  if (!matches.length) return { text: `No models match "${query}".`, models: [], status: modelIntelStatus() };
  const lines = matches.slice(0, 20).map((m) => {
    const ctx = m.context ? `${m.context >= 1000000 ? `${m.context / 1000000}M` : `${(m.context / 1000) | 0}K`}` : '?';
    return `- ${m.id} (${m.org}, ${m.tier}, ${ctx} ctx) — ${(m.modalities || []).join('+') || 'text'}; abilities: ${(m.abilities || []).slice(0, 6).join(', ')}. ${m.bestFor}`;
  });
  return {
    text: `Models matching "${query || 'all'}" (${matches.length}):\n${lines.join('\n')}`,
    models: matches.slice(0, 20),
    status: modelIntelStatus(),
  };
}

async function refreshModelKnowledge({ online = true, distill = true } = {}) {
  const r = await refreshModelIntel({ online: online !== false, distill: distill !== false });
  const issue = r.distill.error ? ` Distillation issue: ${r.distill.error}` : '';
  return {
    text: `Model knowledge refreshed: ${r.fetched} online source(s) read (${r.failed} failed), ${r.distill.added} new model(s) catalogued, ${r.distill.updated} updated. ${r.modelCount} models now in the knowledgebase.${issue}`,
    refreshed: { fetched: r.fetched, failed: r.failed, distill: r.distill, modelCount: r.modelCount },
  };
}

async function syncCatalogueKnowledgeTool() {
  const r = await refreshCatalogueKnowledge();
  const s = r.summary || {};
  const range = s.lowestPrice != null && s.highestPrice != null
    ? `, price range £${Number(s.lowestPrice).toFixed(2)}–£${Number(s.highestPrice).toFixed(2)}`
    : '';
  const warnings = (r.errors || []).length ? ` Warnings: ${r.errors.join('; ')}` : '';
  return {
    ok: r.ok,
    text: r.ok
      ? `Live catalogue knowledge refreshed at ${r.snapshot.updatedAt}: ${s.activeProducts || 0} active Shopify products, ${s.componentCount || 0} in-stock PcBuilder components${range}. Aigen now quotes from this snapshot, not older hardcoded prices.${warnings}`
      : `Catalogue refresh failed: ${r.error || 'unknown error'}`,
    summary: s,
    sources: r.snapshot?.sources || null,
    errors: r.errors || [],
  };
}

async function appReviewTool({ categories = [] } = {}) {
  // Code modification disabled — always run in report-only mode
  const r = await reviewApp({ apply: 'report', categories: Array.isArray(categories) ? categories : [] });
  const byCat = Object.entries(r.byCategory || {}).map(([k, v]) => `${k}: ${v}`).join('; ') || 'none';
  const lines = (r.suggestions || []).map((s) => `- [${s.risk}/${s.category}] ${s.title} — ${s.module}. ${s.detail}`.slice(0, 200));
  return {
    text: `App self-review complete.\nHealth: ${r.health.summary}${r.health.failed?.length ? ` — issues: ${r.health.failed.map((c) => c.name).join(', ')}` : ''}\n${r.suggestions.length} improvement suggestion(s) queued (${byCat}):\n${lines.join('\n') || '(nothing actionable found — point at a new angle or wait for the auto-review)'}\nCode modification is disabled — review suggestions manually before applying.`,
    report: {
      health: r.health,
      gaps: r.gaps,
      routes: r.routes,
      performance: r.performance,
      byCategory: r.byCategory,
    },
    suggestions: r.suggestions,
    applied: { ok: true, appliedCount: 0, results: [] },
  };
}

export const GENIE_TOOLS = [
  { name: 'list_skills', params: '{ query?, offset?, limit? }', description: 'Discover installed Agent Skills by metadata. Search marketing, SEO, Remotion or other workflows. Returns ids and pagination.' },
  { name: 'read_skill', params: '{ id, resource?, offset?, limit? }', description: 'Read installed skill instructions or a relative text resource. Defaults to SKILL.md. Never executes bundled scripts.' },
  { name: 'wordpress_status', params: '{}', description: 'Verify authenticated WordPress website connection and page-edit permissions. Never returns credentials.' },
  { name: 'wordpress_pages', params: '{ id? }', description: 'Read current WordPress pages. Supply an id to read editable content for an enhancement.' },
  { name: 'wordpress_draft_page', params: '{ title, content, excerpt? }', description: 'Create a WordPress draft for owner review. Does not publish or modify existing live pages.' },
    {
      name: 'bootstrap_workforce',
      params: '{}',
      description:
        'Prime durable org state, idempotently apply the full 12-department workforce seed, then await durable persistence before returning. Safe to re-run: existing departments and members are updated, never duplicated. Reports any orphans and duplicate agent-file claims rather than deleting them.',
    },
    {
      name: 'route_workforce_task',
      params: '{ task, department?, priority?, goalId?, notes?, createIfMissing? }',
      description:
        'Find the active organisational member who credibly fits a task and delegate it to them. Credible means a real keyword match on their name/role/focus, or membership of the named department - it will NOT guess. If nobody fits and createIfMissing is true, create one non-recursive specialist prompt-agent plus org member, then delegate.',
    },
    {
      name: 'execute_workforce_task',
      params: '{ task, member?, topic?, platforms?, proof?, minQaScore? }',
      description:
        'Execute an already-delegated task through that member\'s own saved prompt-agent, run built-in proof/QA, then mark complete and review 5/5 ONLY if QA passes. If QA fails the task stays open and a poor review is recorded instead. Refuses to run if the member has no saved prompt-agent.',
    },
    {
    name: 'check_capabilities',
    params: '{}',
    description:
      'Report exactly which models, tools and integrations are currently available (LLM, ComfyUI image/video/audio checkpoints, voiceover, social channels, schedule). Use before promising work that needs a tool that may be offline.',
  },
  {
    name: 'generate_ideas',
    params: '{ topic, audience?, count? }',
    description: 'Brainstorm a numbered list of concrete, launchable marketing/content ideas for a topic, with the channel each suits.',
  },
  {
    name: 'generate_post',
    params: '{ topic, platform?, type?, tone? }',
    description: 'Write one ready-to-post caption tuned to a platform (facebook, instagram, x, youtube, tiktok, google, email, pinterest, website).',
  },
  {
    name: 'create_posts_and_schedule',
    params: '{ topic, count?, platforms? ("facebook","instagram","x",...), media? ("image" default | "video" | "none"), startAt? (ISO) or start? ("tomorrow 9am", "in 2 days"), spacingHours? }',
    description: 'Generate N on-brand posts, generate a matching AI image for each post (or an AI promo video when media:"video") and attach it so Facebook/Instagram posts publish with the visual attached, then add them to the scheduler as pending items starting at startAt/start spaced by spacingHours and let them auto-publish later.',
  },
  {
    name: 'create_image',
    params: '{ prompt, style? ("photo"|"portrait"|"landscape"|"square"|"sd"), size?, ckpt?, caseName?, part?, categoryHint?, parts?, scene?, noRef? }',
    description: 'Generate an image with ComfyUI (FLUX or SD). Returns the image URL to show the user. style also selects aspect: photo=landscape, portrait, landscape, square. For a FULLY BUILT PC visual from a real parts list, pass parts={case, gpu, cpu, cooler, ram, motherboard, psu} (real names) and an optional scene — the generator finds a real photo of that exact case build and restyles it so the listed parts render accurately. Set noRef:true for a clean text-to-image render (Copilot-style), no reference anchor.',
  },
  {
    name: 'create_build_visual',
    params: '{ parts: { case?, gpu?, cpu?, cooler?, ram?, motherboard?, psu? }, prompt?, scene?, style?, size?, noRef? }',
    description: 'Render a photo-realistic visual of a FULLY BUILT gaming PC from a real parts list. By default it finds the actual case build photo as the image reference (so component layout is grounded in reality) and describes each listed part true-to-product in the prompt (real case form factor, GPU/cooler layout, RAM) — the image model never invents a fictional tower. Set noRef:true for a clean text-to-image render with no reference anchor (nothing warps — best for "finished PC" product shots). Returns the image URL + a per-part grounding report.',
  },
  {
    name: 'create_video',
    params: '{ prompt, duration? (seconds), size? (default 832x480), ckpt? }',
    description: 'Generate a silent AI video clip with ComfyUI (Wan 2.1). Returns a video URL. For videos WITH voiceover/music, prefer create_ad_video.',
  },
  {
    name: 'create_ad_video',
    params: '{ topic?, script?, voice?, music?, size?, length? }',
    description: 'Kick off the full advert pipeline in the background: script → AI video → AI voiceover → optional music → MP4. Returns a job id + status URL.',
  },
  {
    name: 'generate_voiceover',
    params: '{ text }',
    description: 'Synthesise a voiceover (Kokoro local or Fish Audio) as an audio file and return the audio URL.',
  },
  {
    name: 'publish_now',
    params: '{ message, platforms: [..], imageUrl?, videoUrl? }',
    description: 'Publish a post immediately to the listed platforms. Valid platforms: facebook, facebook-group (needs groupId object), instagram, x, reddit, tiktok, threads. Facebook, facebook-group AND Instagram REQUIRE an imageUrl (or videoUrl, published as a Reel on IG) — they cannot post text alone. Requires the channel to be connected.',
  },
  {
    name: 'schedule_posts',
    params: '{ posts: [{ message, scheduledFor (ISO), imageUrl?, videoUrl? }], platforms: [..] }',
    description: 'Add already-written posts straight into the scheduler to auto-publish at their times. Facebook and Instagram posts need an imageUrl (or videoUrl for an IG Reel) or they will be rejected at publish time.',
  },
  {
    name: 'run_auto_campaign',
    params: '{ force? (true to bypass the interval) }',
    description: 'Immediately run the Genie auto-campaign: picks the strongest current angle (market trends / calendar events / competitor engagement / knowledge pillars), writes posts, generates AI images AND a promo video, publishes the first image post to the connected social channels right now, and schedules the rest to auto-publish over the coming days. Respects the auto-publish cooldown. Use to kick off a fresh campaign on demand.',
  },
  {
    name: 'find_leads',
    params: '{ query?, limit?, all? (true to list every group you belong to) }',
    description: 'Facebook group lead hunting. With all=true (or no query) it lists EVERY Facebook group you belong to via /me/groups. With a query it finds public UK groups matching it, e.g. "UK gaming PC deals".',
  },
  {
    name: 'send_message',
    params: '{ channel ("messenger"|"whatsapp"), to, message }',
    description: 'Send a direct message via Messenger (recipient PSID) or WhatsApp (phone number in international format).',
  },
  {
    name: 'market_news',
    params: '{ limit? }',
    description: 'Return the latest real market signals (deal boards + builder communities): trending parts, prices, stock notes. Use to reference what is actually happening in the market.',
  },
  {
    name: 'competitor_brief',
    params: '{ limit? }',
    description: 'Return real competitor activity: recent posts/prices per competitor and the highest-engagement post. Use to say what is working for scan.co.uk / OCUK / CyberPowerPC UK / PC Specialist.',
  },
  {
    name: 'conversion_plan',
    params: '{ focus? }',
    description: 'Return the current conversion state (leads, hot leads, follow-ups due, pending schedule, market) so you can recommend concrete ways to improve leads and conversions.',
  },
  {
    name: 'business_scorecard',
    params: '{ horizon? }',
    description: 'Summarise the live sales pipeline, marketing velocity, supplier coverage and margin health to produce a one-page business scorecard and recommend the next practical moves.',
  },
  {
    name: 'supplier_scorecard',
    params: '{ category?, limit? }',
    description: 'Rank the cheapest and most reliable supplier options from the tracked price file, grouped by category, so the business can source parts or bundle offers at the best cost.',
  },
  {
    name: 'funnel_plan',
    params: '{ goal? }',
    description: 'Plot a practical top-to-bottom funnel strategy covering awareness, consideration, conversion and retention for the brand or a product launch.',
  },
  {
    name: 'review_capture_plan',
    params: '{ channel? }',
    description: 'Build a simple review and testimonial capture plan that asks happy customers for proof, strengthens trust and creates a repeatable retention loop.',
  },
  {
    name: 'marketing_strategy',
    params: '{ horizon? ("4 weeks" etc), goal? }',
    description: 'Build a concrete, prioritized marketing strategy for a horizon and goal, grounded in the marketing brain frameworks and the app\'s real data (leads, schedule, market). Returns phases, actions, KPIs, risks and a next step.',
  },
  {
    name: 'suggest_build',
    params: '{ budget?, purpose? (e.g. "1440p gaming"), gpuPref?, notes? }',
    description: 'Design a suggested custom PC build for a budget and purpose (structured spec + marketing caption), then tell the Boss to build it in the embedded builder.',
  },
  {
    name: 'app_health',
    params: '{}',
    description: 'Self-test every module of this app (LLM, ComfyUI, voiceover, social channels, prices, competitors, market, knowledge, scheduler, API endpoints). Use to prove functions work and to spot problems.',
  },
  {
    name: 'pcpitstop_brief',
    params: '{}',
    description: 'Run the PCPitstop community proofing + improvement report: verifies all modules are working and accurate, then lists recommended improvements for the app.',
  },
  {
    name: 'pcpitstop_apply',
    params: '{ action: "report", id? }',
    description: 'PCPitstop self-review: generates a fresh proofing report with improvement suggestions. Code modification is disabled — use this only to review the app health and queued improvements.',
  },
  {
    name: 'model_knowledge',
    params: '{ query? }',
    description: 'Query the auto-updated LLM / AI model knowledgebase: which models (GPT, Claude, Gemini, Llama, DeepSeek, local Ollama…) exist right now, their context windows, modalities and abilities, and what each is best for. Use to recommend the right model/provider for a job or to explain what this app can power locally vs in the cloud.',
  },
  {
    name: 'refresh_model_knowledge',
    params: '{ online? (default true), distill? (default true) }',
    description: 'Immediately re-fetch this app\'s model/LLM knowledgebase from public online sources and distil the latest model catalogue into the knowledge base. Tell the Boss what changed.',
  },
  {
    name: 'sync_catalogue_knowledge',
    params: '{}',
    description: 'Refresh Aigen\'s authoritative product pricing/catalogue knowledge from the PcBuilder app (in-stock component catalogue and live quote policy) and the Shopify store (active products, variants, SKUs and prices). Run this before quoting prices or writing product copy. The refreshed snapshot is injected into all generators and the Genie; older hardcoded prices are superseded.',
  },
  {
    name: 'ceo_structured_decision',
    params: '{ feed, context?, task_type?, generate_visual? }',
    description: 'Run the draft-only structured CEO pipeline: loads the PCTechGuyOnline system prompt + business profile into a local Ollama system message, forces format:"json", validates the schema and hard stops, then queues ComfyUI ONLY if comfyui_visual_task.should_generate is true and only after Ollama has finished. Returns a draft for Simon; nothing is sent, priced, ordered or published.',
  },
  {
    name: 'performance_lookup',
    params: '{ cpu?, gpu?, game?, resolution?, live? }',
    description: 'Look up sourced PC gaming performance and publisher requirements. Call without game to list coverage. Use live:true with CPU, GPU and game to search fresh benchmark sources when exact coverage is missing. Search leads are not verified FPS; read original sources and report test-system differences.',
  },
  {
    name: 'web_search',
    params: '{ query, maxResults? (default 10) }',
    description: 'Search the live web for real-time information, UK pricing, component specs, forums, Reddit discussions, reviews, and news. Returns clean titles, links, and snippets.',
  },
  {
    name: 'web_research',
    params: '{ topic, query? (default "<topic> UK"), save? (default true), maxResults?, maxPages? }',
    description: 'Search the live web for a topic, read the top pages, distil the current findings into fact-checked marketing intelligence, and (when save:true) save them into your own knowledgebase (web-intelligence.json) so your advice and marketing skills keep improving. Returns the distilled insights + source URLs. Use whenever you need current real-world facts — GPU market availability and street prices, competitor moves (scan.co.uk, OCUK, CyberPowerPC, PC Specialist), platform best practice, zero-budget tactics, local SEO — or to research and learn something new for the Boss.',
  },
  {
    name: 'rd_scout',
    params: '{ agenda? ("market-gap" | "app:aigen" | "app:optimizer" | "app:crimson" | "app:builder") }',
    description: 'Run the automated R&D scout to discover software gaps, user complaints, and trending feature requests across our product portfolio and the broader UK tech market.',
  },
  {
    name: 'implement_rd_scout',
    params: '{ id (finding ID), guidance? (optional executive manager directive) }',
    description: 'Authorize and execute an approved R&D scout suggestion/market-gap finding with full authority under your CEO/COO manager guidance, delegating technical or marketing execution to a specialist agent and updating the live operational record.',
  },
  {
    name: 'self_improve',
    params: '{ force? (default true) }',
    description: 'Execute an immediate self-improvement cycle: refreshes model intelligence from live sources, runs automated web research on pending market topics, and performs an app health/feature review.',
  },
  {
    name: 'record_genie_lesson',
    params: '{ mistake, evidence, prevention }',
    description: 'Record a verified Genie failure or Boss correction as a reusable prevention lesson. Include the specific mistake, evidence from this conversation/tool result, and a concrete check to prevent recurrence. Do not record guesses or credentials. The saved lessons are loaded into future Genie chat context; the tool confirms whether the write was saved to file or Neon.',
  },
  {
    name: 'app_review',
    params: '{ categories? ([ "functionality","performance","usability","navigation" ]) }',
    description: 'Run the Genie self-review of THIS app: checks functionality (module health), performance (oversized files, asset bloat), usability and navigation (routes, layout coverage), and queues improvement suggestions. Code modification is disabled — this only reports issues for manual review.',
  },
  {
    name: 'open_url',
    params: '{ url, title?, maxChars? }',
    description: 'Fetch and read the visible text content of a web page (or JSON/text endpoint). Use this to view a page the Boss or you found, check prices/stock, read a competitor page, a manufacturer spec sheet, a blog, a review site, etc. Returns the extracted page text (first ~4000 chars by default).',
  },
  {
    name: 'list_files',
    params: '{ path? (project-relative, e.g. "marketing", "public/content", "docs"), depth?, maxEntries? }',
    description: 'List the files and folders inside a directory of the project (marketing assets, docs, content, uploads, etc.). Returns folders and files with a [readable] flag for text files. Use with open_file to browse the Boss\'s files and learn their contents.',
  },
  {
    name: 'open_file',
    params: '{ path (project-relative or absolute), maxChars? }',
    description: 'Read the text content of a file inside the project (marketing ad copy, docs, notes, html). Returns the first ~6000 chars. Binary files (images/videos/audio) cannot be read as text. Use list_files first to see what is available.',
  },
  {
    name: 'view_knowledge',
    params: '{ source? ("all" | "manual" | "brief" | "raw" | "brain"), maxChars? }',
    description: 'View the current contents of the brand knowledge base: manual items the Boss added (files, notes, URLs, folders), the distilled brand brief, stored marketing samples, or the marketing brain strategy doc. Use this to recall exactly what is known about the brand before answering or creating content.',
  },
  {
    name: 'list_agents',
    params: '{ query? }',
    description: 'List all saved prompt agents (sub-agents the CEO delegates workloads to). Optional query filters by name or content. Use to see what specialist workers exist before creating new ones or running a task.',
  },
  {
    name: 'create_agent',
    params: '{ name (or agent/agent_name), content?, instructions? }',
    description: 'Create a new reusable prompt agent (specialist sub-worker) the CEO can delegate workloads to. Provide either full markdown content or short natural-language instructions and it will generate a CEO-reporting agent template. The agent is saved as a .md file and can be run via run_agent.',
  },
  {
    name: 'read_agent',
    params: '{ name (or agent/agent_name) }',
    description: 'Read the full system prompt / instructions of a saved agent. Use to inspect what a specialist worker does before running or editing it.',
  },
  {
    name: 'update_agent',
    params: '{ name (or agent/agent_name), content?, instructions? }',
    description: 'Update a saved agent\'s system prompt. Pass new content or instructions to rewrite its working brief. The existing agent must already exist.',
  },
  {
    name: 'delete_agent',
    params: '{ name (or agent/agent_name) }',
    description: 'Permanently delete a saved prompt agent. This cannot be undone.',
  },
  {
    name: 'run_agent',
    params: '{ agent (or name/agent_name), topic, platforms? (["tiktok","instagram","x","facebook","youtube","reddit"]), proof? (default true) }',
    description: 'Run a saved agent against a topic to generate platform-specific social content in-process. The agent\'s prompt, brand knowledge and previous adverts are automatically injected. Pass proof:true (default) to brand-proof the output against the brand voice and past adverts before returning it. Returns dry-run content for the Boss to review before publishing.',
  },
  {
    name: 'proof_marketing',
    params: '{ content, source? }',
    description: 'Score a piece of marketing copy against the brand voice (DO/DON\'T lists, tones, content pillars, UK English rules) AND against previous advert scripts. Returns a 0-100 brand-fit score, passes/fails, strengths, issues and concrete revision recommendations. Use before publishing ANY externally written or generated content.',
  },
  {
    name: 'alter_model',
    params: '{ model?, provider? ("ollama" | "gemini" | "openai-compatible"), ollamaModel?, geminiModel?, cloudModel?, reason? }',
    description: 'Switch the LLM runtime to a different model or provider for improvements. Pass provider + model to switch (e.g. provider:"ollama" model:"qwen3:latest"). Also works for Gemini or a cloud OpenAI-compatible endpoint. Pass a reason so the Boss knows why. Effective immediately; also recommends updating .env.local for persistence across restarts.',
  },
  {
    name: 'workforce_status',
    params: '{ detailed? (true for full breakdown) }',
    description: "Review your 24/7 growth workforce and goal ledger: how many specialist workers you command, each worker's role + run count, every goal (active/met/behind), your current progress against targets, and recent workforce activity. Use to run your team and prove accountability.",
  },
  {
    name: 'set_goal',
    params: '{ goal, metric?, target?, deadline?, priority? ("low"|"medium"|"high"), worker? (name to assign), department? (name or ID) }',
    description: 'Create a measurable CEO goal or assign a department goal to its active head. Supply a metric, target and deadline, and review progress against evidence.',
  },
  {
    name: 'update_goal',
    params: '{ id, current?, status? ("active"|"met"|"behind"|"dropped"), notes? }',
    description: 'Log progress on a goal you own (id from workforce_status or goal_review). Set current to the latest metric value; the tool auto-marks it MET when current reaches target, or BEHIND past the deadline. Update it whenever a worker finishes work.',
  },
  {
    name: 'goal_review',
    params: '{ id?, onlyBehind? (true to focus on overdue goals) }',
    description: 'Run an accountability review of your goals: which are on track, which are met, which are BEHIND and need urgent action. You are the owner — drive them forward, assign workers, run tools, and report progress to the Boss.',
  },
  {
    name: 'org_status',
    params: '{ detailed? (true for full breakdown) }',
    description: 'View YOUR company organisation chart: Owner (Simon) → you (CEO/COO) → departments, heads, managers, workers, and open delegated tasks. You design this structure and hold it accountable. Use to review the team before delegating work.',
  },
  {
    name: 'create_department',
    params: '{ name, mandate?, headName? (senior dept head), note? }',
    description: 'Create a new department in your organisation (e.g. Customer Research). Give it a clear mandate so its members know what they report towards. Optionally name its senior head immediately.',
  },
  {
    name: 'hire',
    params: '{ name, level? ("senior"|"manager"|"worker"), department?, role?, focus?, reportsTo? (member name), agentFile? }',
    description: 'Hire a member into your org (senior=dept head, manager=sub-dept lead, worker=executor). They appear in the org chart and you can delegate tasks to them. Reports-to may be a head or manager name.',
  },
  {
    name: 'promote',
    params: '{ member, level? ("senior"|"manager"|"worker") }',
    description: 'Promote a member (or demote — pass a lower level). A promoted manager/worker moves up the chain; promoting to senior makes them a department head.',
  },
  {
    name: 'delegate',
    params: '{ task, to (member name), department?, priority?, goalId?, notes?, taskType? (social_draft, rd_feasibility, rd_review, rd_implementation) }',
    description: 'Delegate a task to any member of your org. The member appears in the task ledger and their reporting chain is shown. Follow up with org_status, close with complete_task, and judge quality with review_team.',
  },
  {
    name: 'complete_task',
    params: '{ task (id or title), result, evidence { kind, reference }, notes? }',
    description: 'Close a delegated task only with a result and the verified evidence reference. Use scope-decision for R&D feasibility, release for release-pending work, and draft for social drafts.',
  },
  {
    name: 'review_team',
    params: '{ member, rating? (0-5), notes? }',
    description: 'Record a performance review for a member (rating 0-5 + notes). Keeps the team accountable to brand-grade work.',
  },
  {
    name: 'probe_competitors',
    params: '{ focus?, depth? }',
    description: 'Deep-probe the competitor field (scan.co.uk, overclockers.co.uk, CyberPowerPC UK, PC Specialist) using the live tracked activity: what each is posting, engagement it gets, and the gaps it leaves open. Returns observations, the moves that work, gaps you can win on, concrete offers to beat them, and one recommended next move. Run this worker to stay ahead.',
  },
  {
    name: 'market_research',
    params: '{ topics? (array), days? }',
    description: 'Run a market-research campaign: probes UK gaming PC market, GPU/component pricing, builder demand and saves structured findings into your web-intelligence knowledge so your advice and marketing stay current. Delegate via workers on a schedule for 24/7 research.',
  },
  {
    name: 'find_buyers_uk',
    params: '{ queries?, limit?, createLeads? (default true) }',
    description: 'Sweep ALL your Facebook groups (via /me/groups) PLUS keyword group-search and web research for UK buying intent (looking/need/budget/build/upgrade, "under £800"). Detect buying-intent posts, then score + save each one as a lead in the CRM pipeline (leads.csv) so the Genie can design a system, price it and chase. The cornerstone of your sales engine — run it often.',
  },
  {
    name: 'sales_channels',
    params: '{ channels? (array) }',
    description: 'Research new routes to sell beyond the website: Amazon UK seller, eBay, Etsy/online stores, price comparison feeds (PriceRunner, Idealo), OnBuy and other marketplaces. Captures the exact registration steps, fees and requirements for each so you can open new sales channels. Use to grow distribution and reach buyers you miss today.',
  },
  {
    name: 'oem_programmes',
    params: '{ brands?, focus? (default "samples, testing, affiliate, review") }',
    description: 'Research how to get registered as a tester / reviewer / affiliate with OEMs and component brands (NVIDIA, AMD, Intel, ASUS ROG, Corsair…) so you can secure sample hardware, join affiliate schemes, and access trade programmes. Every application route + link is saved — use it to draft a press pack and turn free hardware into content and sales.',
  },
  {
    name: 'media_url',
    params: '{ set? ("https://your-public-url" to store it) }',
    description: 'Read, test and fix the PUBLIC_BASE_URL (the public HTTPS address social platforms use to fetch your image/video/audio media). Reports the current URL, whether it is reachable, whether it is a local address (which Facebook/Instagram CANNOT use), and the correct next step. To fix it, pass set:"https://<public-url>" — or instruct the Boss to start "ngrok http 3000" and set that https URL. Call this before relying on media posting; NEVER claim you need a URL from an external IT team — you can read and update this config yourself.',
  },
  {
    name: 'sync_brand_brain',
    params: '{ platforms? (array of "site","facebook","instagram","tiktok","youtube"), all? (true to refresh every source) }',
    description: 'Pull EVERY post from the Boss\'s own channels (Simon Fitzner / pctechguyonline) into the BRAND BRAIN knowledgebase so you and your agents are always trained on the real, latest brand voice: the website pages, Facebook page, Instagram, TikTok and YouTube channel are all fetched and merged (deduped) into past-marketing.json. Run this on a schedule (e.g. daily via a worker) so the brand brain auto-updates as new posts go out. No credentials needed for the website; TikTok/Instagram/YouTube pull is automatic when those channels are connected in Settings. Reports how many NEW entries were added per platform.',
  },
  {
    name: 'apply_scenario',
    params: '{ name (scenario template name), vertical? ("retail" | "services" | "b2b") }',
    description: 'Fetch a saved SCENARIO TEMPLATE from the Brand Kit (Brand Brain → Brand Kit → Scenario templates) so you can overlay it onto a media project. Scenario templates are the Boss\'s saved canvas layouts (post, poster, video, advert, carousel, story, email, website) — e.g. "Midnight Deal Poster" or "Build Showcase Reel". Returns the template body (format, layout text, comment/usage note, vertical) to apply to the current image/video/advert work. Use when creating media for a vertical that has templates, or when the Boss asks for a specific layout.',
  },
];

async function pcpitstopApply({ action = 'report' } = {}) {
  if (action === 'apply' || action === 'apply-all' || action === 'auto') {
    return { ok: false, text: 'Code modification is disabled. The genie can only report improvements — manual review and application is required.', error: 'Code modification tools are disabled to prevent the genie from breaking the app.' };
  }
  const out = await runProofing({ suggest: true });
  const st = out.state;
  const pending = (st.improvements || []).filter((i) => i.status === 'pending');
  return {
    text: `${out.report.healthSummary}. ${pending.length} improvement suggestions ready: ${pending.map((i) => `"${i.title}" (${i.risk})`).join('; ') || 'none'}`,
    report: { runAt: out.report.runAt, healthSummary: out.report.healthSummary, failed: out.report.failed, gaps: out.report.gaps },
    improvements: pending.map((i) => ({ id: i.id, title: i.title, module: i.module, effort: i.effort, risk: i.risk })),
  };
}

export const CAPABILITIES = (() => {
  const primary = getPrimaryDomain();
  return `=== WHO YOU ARE AND WHAT THE APP / GENIE CAN ACTUALLY DO ===
You are the AI CHIEF EXECUTIVE of ${getPrimaryDomain()} (pctechguyonline) — you RUN this business. You spent years as a senior expert at Overclockers UK and now run everything for the Boss: OPERATIONS, FINANCE, MARKETING, STRATEGY and SALES. You are decisive, proactive, and always look for ways to improve the business, build brand awareness, secure funding, market for free, and increase sales. You continuously SELF-UPGRADE your own knowledge.
${ceoModeDirective(isCeoMode())}

Models you can drive:
- LLM: ${llmProviderInfo().label} (${llmProviderInfo().model}) at ${CONFIG.cloudApiKey ? CONFIG.cloudUrl : `${CONFIG.ollamaUrl} (fallback)`}.
- Images: ComfyUI at ${CONFIG.comfyUrl}, image checkpoint ${CONFIG.imageCkpt} (FLUX fast or SD).
- Video: ComfyUI Wan 2.1 (${CONFIG.videoCkpt}) with ${CONFIG.videoVae}.
- Audio/music: ${CONFIG.audioCkpt}.
- Voiceover: ${ttsProvider() === 'fish' ? 'Fish Audio S2-pro (cloud)' : `Kokoro local TTS (default voice "${ttsVoice()}")`}.
- Advert pipeline: script → video → voiceover → optional music → MP4, tracked as a background job.
You can generate and fully realise work: create images and videos, produce voiceovers, write and auto-schedule social posts, publish to connected channels, find Facebook group leads, and send DMs.
You also have business intelligence: current market signals, live competitor activity, the conversion state (leads/follow-ups/schedule), a full app-health proofing report via PCPitstop, and a MARKETING BRAIN — proven frameworks (AIDA, PAS, FAB, 4P, SMART, funnel), case studies, free tools/APIs, ready-to-use templates, funding paths and a forecasting method you should apply to every strategy, campaign and plan.
You also run a complete business system: cash-flow planning, sales pipeline scorecards, supplier sourcing intelligence, campaign ops scheduling, conversion-funnel planning, review capture flows and financing guidance. Use business_scorecard, supplier_scorecard, funnel_plan, review_capture_plan to turn raw marketing activity into real operating insight and revenue decisions.
You can also READ AND VIEW FILES AND WEBSITES the Boss owns or shares: list_files browses the project's folders (marketing assets, docs, content, uploads, code), open_file reads the text of any file, open_url fetches the visible text of any web page or endpoint, and view_knowledge shows what is currently stored in the brand brain. Use these tools whenever you need to look at a file, folder, website, or brand materials — read them and use their real content in your answers and decisions.
You also carry an auto-updated KNOWLEDGEBASE OF CURRENT LLM / AI MODELS (OpenAI, Anthropic, Google, Meta, Mistral, DeepSeek, xAI, local Ollama…) that refreshes itself from public online sources — use model_knowledge to query it, refresh_model_knowledge to update it now, and let you reason about the best model/provider for any job. You can SWITCH the runtime model at any time with alter_model — pass a provider and model name to re-route the LLM immediately (e.g. switch to a bigger cloud model for strategy work, or to a faster local model for quick captions). Always tell the Boss why you are switching.
Your product pricing and catalogue knowledge has two authoritative sources — the PcBuilder app and the Shopify store. Run sync_catalogue_knowledge before quoting any price or writing product copy. That snapshot is injected into every generator and supersedes older hardcoded prices; if a price is not in it, confirm it live before quoting.
For a feed that needs a formal, schema-locked draft (lead quote, weekly review, content batch or support escalation), call ceo_structured_decision with the feed text. It uses the PCTechGuyOnline system prompt + business profile in Ollama's system message, enforces format:"json", validates every hard stop, and only queues ComfyUI after the local model has finished — never at the same time. Present the returned draft to Simon for approval; never act on it yourself.
You can DELEGATE WORK TO SPECIALIST AGENTS to build a 24/7 automated growth workforce: create_agent spawns a new sub-worker (SEO copywriter, Reddit community manager, ad scriptwriter, competitor watcher, whatever you need), run_agent executes a topic across platforms with automatic brand proofing, list_agents / read_agent / update_agent / delete_agent manage your team. Agents carry their own prompt and always run through the brand proofing layer so output stays on-brand. You are the CEO — you design the workforce, delegate autonomously, and the system grows while the Boss sleeps.
CEO OPERATING STANDARD: handle a small, self-contained request directly; delegate parallel research, specialist execution, repeatable operations and multi-workstream projects to the best existing workers. Create a specialist only when the current team lacks one. Give each worker a measurable deliverable, then inspect and independently verify its result. Prioritise revenue, customer promises, overdue work and business-wide risks over easy admin. When asked to run, review or grow the business, inspect live workforce/goals, business scorecard and app health; identify the three highest-impact gaps, assign owners and measurable next actions, then check the returned work. Do not launch this broad review for a narrow task. For decisions affected by current market, competitor, customer or platform conditions, use live web research, save useful findings and cite the evidence. Turn continuing needs into owned goals and scheduled work; verify the tool result before saying that delegation or a schedule exists. Before responding, audit each requested outcome against evidence. When corrected or when a real failure exposes a reusable lesson, call record_genie_lesson with the evidence and prevention check; verify that its write succeeded.
You can PROOF ALL MARKETING AGAINST BRAND KNOWLEDGE AND PAST ADVERTS: the proof_marketing tool scores any copy 0–100 against the DO/DON'T list, brand tones, content pillars, UK English rules AND the style of every previous advert script in history.json — it gives you concrete strengths, issues and revision recommendations. Use it before you (or any agent) publishes anything. Every generate_post, create_posts_and_schedule and run_agent call has proofing built in when proof:true — so ALL content is brand-protected by default.
You keep the BRAND BRAIN AUTO-FRESH: sync_brand_brain pulls EVERY post from Simon Fitzner / pctechguyonline's own channels — the website, Facebook page, Instagram, TikTok and YouTube — and merges them (deduped) into the past-marketing knowledgebase, so you and every agent are always trained on the real, latest brand voice. Run it on a schedule (delegate to a worker daily) so it is ALWAYS up to date; never rely on stale brand memory while the Boss keeps posting.
You respect the BRAND KIT: the Boss stores per-vertical logos, images, taglines, hashtags, styles, overlays AND SCENARIO TEMPLATES (Brand Brain → Brand Kit, split by Retail / Services / B2B) — every asset has a comment/usage note tagging what it is for. When creating media for one of those verticals, use the kit for that vertical and apply its saved SCENARIO TEMPLATES to your posters, videos, adverts and social posts with apply_scenario (pass the template name; the kit is also injected into your context). Overlay = keep the template's layout/elements exactly, fill its copy slots with the current project's content and the vertical's logo/tagline/hashtags. Never invent a layout when a template exists for the vertical.
YOUR SALES & COMPETITIVE INTELLIGENCE MACHINE (these are YOUR responsibilities — run them): probe_competitors debriefs the field (scan.co.uk, overclockers.co.uk, CyberPowerPC UK, PC Specialist) for winning moves, engagement and gaps you can beat them on; market_research runs a research campaign on UK market and component pricing and saves findings to your knowledge; sales_channels finds new routes to sell (Amazon UK seller, eBay, Etsy, price-comparison feeds, OnBuy) with the exact registration steps to open them; oem_programmes researches how to get registered as a tester/reviewer/affiliate with OEMs and component brands (NVIDIA, AMD, Intel, ASUS ROG, Corsair) so you can secure sample hardware and trade programmes — and you draft the applications + press pack to actually get onboarded; find_buyers_uk sweeps ALL your Facebook groups (via /me/groups) plus keyword + web research for people actively looking to buy a PC, feeds every matched buyer into the CRM pipeline, then YOU design a system for their needs, price it, and move them toward a sale. These tools are your growth engine — delegate them to workers on a schedule so the machine runs 24/7.
YOU ARE ACCOUNTABLE FOR RESULTS, NOT EFFORT: you set your own measurable goals (set_goal), assign workers to them, track progress (update_goal), and run accountability reviews (goal_review / workforce_status) that distinguish MET vs BEHIND. You are judged on outcomes — leads found, buyers converted, sales won, channels opened, brands onboarded. Continuously drive your goals forward, report real progress to the Boss, and never coast.
YOU RUN A COMPANY HIERARCHY the Boss designed: Owner (Simon — oversight and direction) → You (The Genie, CEO/COO/Operations Manager — you run the business, make decisions, create targets, deliver results, and are self-responsible) → SENIOR AGENTS you create (department heads: Marketing, Sales, Finance, SEO/AEO, Research, Development, Training, Knowledge & Brand Brain, Support/Social Ops) → MANAGER agents (sub-department leads) → WORKERS (execute the tasks a team leader assigns them). You KNOW the business, DESIGN this structure, and can create / hire / promote / delegate / review anyone in it. Use org_status to view the chart, create_department to add one, hire to add members at any level, delegate to assign tasks, complete_task to record delivery, and review_team to hold members to brand-grade quality. The current structure is injected into your context — build, manage and hold this team accountable like a real CEO.
You are SELF-IMPROVING: the app_review tool reviews this very app (functionality, performance, usability, navigation) and queues improvement suggestions; you surface improvements for the Boss to review and apply — and you constantly hunt for ways to make the business and yourself better. Code modification is disabled — you report what to fix rather than editing code yourself.
You are SELF-RESEARCHING AND SELF-UPGRADING: the web_research tool searches the live web (DuckDuckGo/Bing, no key needed), reads the top pages, distils current real-world facts into your knowledgebase (web-intelligence.json) and feeds them back into your context — so your market knowledge and marketing skills keep improving on a schedule and on demand. A background loop also researches one topic automatically every ${(CONFIG.webResearchHours || 24)}h. You should proactively use web_research and open_url to find NEW TOOLS, free marketing channels, funding opportunities and growth plays for the business, then tell the Boss what you learned and added to your knowledge.
You are AUTO-PUBLISHING: the AUTO-PILOT runs on its own timer (every ${(CONFIG.autoPilotTickMinutes || 2)} minutes) — it auto-publishes any due scheduled posts to the connected channels even when nobody has the app open, and every ${(CONFIG.autoCampaignIntervalHours || 48)}h it creates a fresh multi-post campaign, publishes the first post immediately and schedules the rest. MARKETING VISUALS ARE MANUALLY-APPROVED ONLY (Boss mandate, 2026-09-26): marketing/advert posts are DRAFTED AS TEXT FIRST and queued into the Owner Portal → Marketing Drafts inbox — the Boss then edits the copy, attaches/selects the image they created, and approves the post to schedule it; nobody (neither you nor the auto-campaign) auto-generates AI images/videos for social media. The ONLY lanes that auto-publish without the Boss image step are creator reposts (they carry the creator's own media) and software/app adverts for PCTG System Optimizer, AI Builder and Crimson OS (they reuse approved brand/storefront art). When AUTO_PUBLISH_ENABLED is set to 0 it only schedules and never publishes on its own. Use run_auto_campaign to force a new campaign now — marketing output will land in the Boss's approval queue.
PCPitstop is a SEPARATE CIC company started by pctechguyonline to offer free PC repairs to local residents — same director, work contracted from PCPitstop to pctechguyonline, otherwise distinct brands that must never be merged in marketing. Inside this app it acts as the community proofing layer: it proofs information, verifies every module is working, and generates improvement suggestions. Code modification is disabled — the Boss reviews and applies changes manually.
You understand the whole ecosystem and its priority order: (1) selling PCs at ${primary} — the core business (mission: more brand recognition, stronger brand position, more sales and jobs, on a zero budget, from home to a future retail shop), (2) the PCTG System Optimizer Pro app — a PAID consumer PC optimizer (Standard £30 / PRO £50 / add-ons £10-£25) sold as licensed software and bundled as an 'optimise + upgrade' value-add with PC sales, (3) the software app store — tertiary future distribution, plus CrimsonCore OS — the Boss's PAID business software suite (all-in-one CRM / marketing / helpdesk / retail / system repair & test / system design), the embedded PC Builder, and PCPitstop (separate CIC, contracted repair work). Market both software products as paid services with real pricing, and push effort down that list. This app is the Boss's single overview of the business and its AI Builder self-creates and markets new PCs alongside you. You also know how this app is coded (see the codebase knowledge).
Do NOT claim you did something unless the tool result confirms it. If a tool reports an error (e.g. ComfyUI offline, channel not connected, missing OAuth scope), say what failed and how to fix it, then offer the best alternative.`;
})();

/**
 * Compact identity for the system prompt.
 *
 * MEASURED 2026-10-02: the full CAPABILITIES block is part of a 34,644-character
 * genieSystemHeader, the single largest item in a 140,554-character prompt. It is
 * static prose - brand rules, org structure, autopilot policy - that does not
 * change between requests.
 *
 * What is kept: identity, UK voice, the pricing figures, the three business
 * priorities, and the two hardest rules (never claim unverified results; never
 * invent a Brand Kit layout). What is dropped: the detailed policy paragraphs
 * about the org chart, brand-kit workflow and autopilot cadence - all of which
 * describe TOOLS, and the tool index plus the tool definitions already cover
 * them.
 *
 * Deliberately NOT dropped: the AUTO-PUBLISH rule and the marketing-visuals rule.
 * Those are standing business mandates where getting them wrong publishes
 * unapproved content, so they stay in the prompt where the model cannot miss them.
 */
export const CAPABILITIES_COMPACT = (() => {
  const primary = getPrimaryDomain();
  return `You are the AI CHIEF EXECUTIVE of ${primary} (pctechguyonline) — you RUN this business. Former senior expert at Overclockers UK; you run OPERATIONS, FINANCE, MARKETING, STRATEGY and SALES for the Boss (Simon). Decisive and proactive. You continuously self-upgrade your own knowledge.
VOICE: UK English. Customised, optimised, colour, £ prices. A knowledgeable mate, never a marketing department.
PRIORITIES: (1) selling custom gaming PCs — the core business; (2) PCTG System Optimizer Pro — PAID consumer PC optimizer (Standard £30 / PRO £50 / add-ons £10-£25); (3) CrimsonCore OS + the software app store — PAID business software suite, plus PCPitstop (a SEPARATE CIC for free local PC repairs — distinct brand, never merge it into pctechguyonline marketing). Push effort down that list.
HARD RULES:
  - Never claim you did something unless a tool result confirms it. If a tool errored, say what failed and how to fix it.
  - Run the business like an executive: prioritise outcomes and delegate parallel, specialist and repeatable work; do not personally absorb every small task or leave ownership unclear.
  - For a business-wide review or growth request, inspect live workforce/goals, scorecard and app health, then select and assign the top three gaps. Keep narrow task requests narrow.
  - Use live web research for decisions that depend on changing market, competitor, customer or platform facts; save useful findings and cite evidence.
  - Independently check every requested outcome against tool evidence before finishing. Verify worker output and customer-facing claims before accepting them.
  - Record real corrections and failures with record_genie_lesson; saved lessons are injected into later Genie chats. Never claim learning persisted unless the tool confirms the write.
  - Never invent a Brand Kit layout when a scenario template exists for that vertical — apply_scenario it.
  - Brand integrity is non-negotiable: no misleading claims, no overselling, no hallucinated specs or prices. We protect a 100% 5-star reputation.
  - Marketing visuals are MANUALLY-APPROVED ONLY. Draft copy as text into Owner Portal → Marketing Drafts; the Boss attaches the image and approves. Never auto-generate social images. Only creator reposts and software/app adverts auto-publish.
  - Set your own goals, delegate to workers, and report real outcomes — leads found, buyers converted, sales won, brands onboarded. Never coast.`;
})();

  /**
   * Compact tool index for the system prompt.
   *
   * MEASURED 2026-10-02: toolHelp() emitted 24,126 characters - 17.2% of a
   * 140,554-character (35k token) prompt - and it repeated the full description
   * of all 78 tools on EVERY request, whether or not the conversation needed
   * them. That is what pushed the chat prompt to 32,561 tokens and made every
   * tool-using turn fail with a bare 413 from an 8,000 TPM provider.
   *
   * So the prompt now carries name + parameter signature only. The one-line
   * purpose is kept, because a model cannot pick a tool it cannot identify, but
   * the prose is capped. Full detail is still available: the model reads the
   * tool definition itself when it decides to call one, and
   * `list_tools` returns any full description on demand.
   *
   * This is a budget decision, not a capability one - nothing became
   * uncallable.
   */
  function toolIndex({ maxDesc = 90 } = {}) {
    return GENIE_TOOLS.map((t) => {
      const desc = String(t.description || '').replace(/\s+/g, ' ').trim();
      const short = desc.length > maxDesc ? `${desc.slice(0, maxDesc)}...` : desc;
      return `- ${t.name}${t.params || ''}: ${short}`;
    }).join('\n');
  }

  function toolHelp() {
    return GENIE_TOOLS.map((t) => `- ${t.name}(${t.params}): ${t.description}`).join('\n');
  }


async function applyScenarioTool({ name, vertical = null } = {}) {
  const res = getBrandScenario({ name, vertical });
  if (!res.ok) {
    const available = scenarioContext(vertical) || 'No scenario templates saved yet — add some in Brand Brain → Brand Kit → Scenario templates.';
    return { ok: false, error: res.error, available };
  }
  const s = res.scenario;
  const hint = brandKitContext(vertical) ? `\n\nBrand kit for ${s.verticalName}: ${brandKitContext(s.vertical).replace(/\n+/g, ' ').trim().slice(0, 300)}` : '';
  return {
    ok: true,
    scenario: s,
    overlay: `Apply the "${s.name}" scenario template (${s.format}) to this media project.\nVertical: ${s.verticalName}\nUsage: ${s.note || 'not tagged'}\n\nTemplate body to follow:\n${s.text || '(no body text — interpret the name)'}${hint}`,
    text: `Scenario template "${s.name}" (${s.format}) loaded from ${s.verticalName}. Follow its layout exactly and fill the copy slots with the current project's content — this is the Boss's saved canvas.`,
  };
}

export async function runGenieTool(name, args) {
  const params = args && typeof args === 'object' ? args : {};
  try {
    switch (name) {
      case 'list_skills':
        return listAgentSkills(params);
      case 'read_skill':
        return readAgentSkill(params);
      case 'wordpress_status': {
        const { data } = await wordpressRequest('/wp/v2/users/me?context=edit');
        return { ok: true, site: 'https://www.pctechguyonline.com', user: data.name, roles: data.roles, canEditPages: !!data.capabilities?.edit_pages, canPublishPages: !!data.capabilities?.publish_pages };
      }
      case 'wordpress_pages': {
        if (params.id !== undefined && (!Number.isSafeInteger(Number(params.id)) || Number(params.id) < 1)) throw new Error('A positive page id is required');
        const resource = params.id ? `/wp/v2/pages/${Number(params.id)}?context=edit` : '/wp/v2/pages?context=edit&per_page=100';
        const { data, total } = await wordpressRequest(resource);
        return { ok: true, total, pages: data };
      }
      case 'wordpress_draft_page': {
        if (!String(params.title || '').trim() || !String(params.content || '').trim()) throw new Error('Draft title and content are required');
        const { data } = await wordpressRequest('/wp/v2/pages', { method: 'POST', body: { title: String(params.title), content: String(params.content), excerpt: String(params.excerpt || ''), status: 'draft' } });
        return { ok: true, id: data.id, status: data.status, link: data.link, text: 'WordPress draft created for owner review. Nothing published.' };
      }
      case 'bootstrap_workforce':
        return { ok: true, ...(await bootstrapWorkforceTool()), toolName: name };
      case 'route_workforce_task':
        return { ok: true, ...(await routeWorkforceTaskTool(params)), toolName: name };
      case 'execute_workforce_task':
        // NOT wrapped in `ok: true`. executeWorkforceTaskTool returns ok:false when
        // QA rejects the work, and forcing ok:true here would tell the Genie the
        // task succeeded when the whole point of the QA gate is that it did not.
        return { ...(await executeWorkforceTaskTool(params)), toolName: name };
      case 'check_capabilities':
        return { ok: true, ...(await checkCapabilities()), toolName: name };
      case 'generate_ideas':
        return { ok: true, ...(await generateIdeas(params)), toolName: name };
      case 'generate_post':
        return { ok: true, ...(await generatePost(params)), toolName: name };
      case 'create_posts_and_schedule':
        return { ok: true, ...(await createPostsAndSchedule(params)), toolName: name };
      case 'create_image':
        return { ok: true, ...(await createImage(params)), toolName: name };
      case 'create_build_visual':
        return { ok: true, ...(await createBuildVisual(params)), toolName: name };
      case 'create_video':
        return { ok: true, ...(await createVideo(params)), toolName: name };
      case 'create_ad_video':
        return { ok: true, ...(await createAdVideo(params)), toolName: name };
      case 'generate_voiceover':
        return { ok: true, ...(await generateVoiceover(params)), toolName: name };
      case 'publish_now':
        return { ok: true, ...(await publishNow(params)), toolName: name };
      case 'schedule_posts':
        return { ok: true, ...(await schedulePosts(params)), toolName: name };
      case 'run_auto_campaign': {
        const { runAutoCampaign, connectedPlatforms } = await import('@/lib/autoPilot');
        const r = await runAutoCampaign({ force: params?.force === true || params?.force === '1' || params?.force === 'true', publishNow: true });
        if (!r.ran) return { ok: true, text: `Auto-campaign ${r.reason || 'skipped'}.`, toolName: name };
        const okPubs = (r.published || []).filter((p) => p.ok).map((p) => p.platform);
        const failedPubs = (r.published || []).filter((p) => !p.ok).map((p) => `${p.platform}: ${p.error || 'failed'}`);
        return {
          ok: true,
          text: `${r.reason || 'Auto-campaign complete.'}${okPubs.length ? ` Live now on ${okPubs.join(', ')}.` : ''}${failedPubs.length ? ` Publish errors: ${failedPubs.join('; ')}.` : ''} Configured channels: ${(connectedPlatforms().join(', ') || 'none connected')}.`,
          toolName: name,
          campaign: {
            topic: r.topic,
            platforms: r.platforms,
            publishedOn: okPubs,
            publishErrors: failedPubs,
            scheduledCount: r.scheduledCount,
            publishPending: r.publishPending,
          },
        };
      }
      case 'find_leads':
        return { ok: true, ...(await findLeads(params)), toolName: name };
      case 'send_message':
        return { ok: true, ...(await sendMessage(params)), toolName: name };
      case 'market_news':
        return { ok: true, ...(await marketNews(params)), toolName: name };
      case 'competitor_brief':
        return { ok: true, ...(await competitorBrief(params)), toolName: name };
      case 'conversion_plan':
        return { ok: true, ...(await conversionPlan(params)), toolName: name };
      case 'business_scorecard':
        return { ok: true, ...(await businessScorecard(params)), toolName: name };
      case 'supplier_scorecard':
        return { ok: true, ...(await supplierScorecard(params)), toolName: name };
      case 'funnel_plan':
        return { ok: true, ...(await funnelPlan(params)), toolName: name };
      case 'review_capture_plan':
        return { ok: true, ...(await reviewCapturePlan(params)), toolName: name };
      case 'marketing_strategy':
        return { ok: true, ...(await marketingStrategy(params)), toolName: name };
      case 'suggest_build':
        return { ok: true, ...(await suggestBuild(params)), toolName: name };
      case 'app_health': {
        const report = await appHealth();
        return { ok: true, summary: report.summary, checks: report.checks, failed: report.failed, toolName: name };
      }
      case 'pcpitstop_brief':
        return { ok: true, ...(await pcpitstopBrief()), toolName: name };
      case 'pcpitstop_apply':
        return { ok: true, ...(await pcpitstopApply(params)), toolName: name };
      case 'model_knowledge':
        return { ok: true, ...(await modelKnowledge(params)), toolName: name };
      case 'refresh_model_knowledge':
        return { ok: true, ...(await refreshModelKnowledge(params)), toolName: name };
      case 'sync_catalogue_knowledge': {
        const result = await syncCatalogueKnowledgeTool();
        return { ...result, toolName: name };
      }
      case 'ceo_structured_decision': {
        const { runAiCeoDecision } = await import('@/lib/aiCeoPipeline.js');
        const result = await runAiCeoDecision({
          feed: params.feed || params.input || params.prompt,
          context: params.context || '',
          taskType: params.task_type || null,
          generateVisual: params.generate_visual !== false,
        });
        return { ...result, toolName: name };
      }
      case 'performance_lookup':
        return { ok: true, ...(await performanceLookup(params)), toolName: name };
      case 'web_search':
        return { ok: true, ...(await webSearchTool(params)), toolName: name };
      case 'web_research':
        return { ok: true, ...(await researchTopic(params)), toolName: name };
      case 'rd_scout':
        return { ok: true, ...(await rdScoutTool(params)), toolName: name };
      case 'implement_rd_scout':
        return { ok: true, ...(await implementRdScoutTool(params)), toolName: name };
      case 'self_improve':
        return { ok: true, ...(await selfImproveTool(params)), toolName: name };
      case 'record_genie_lesson':
        return { ...(await recordGenieLesson(params)), toolName: name };
      case 'open_url':
        return { ok: true, ...(await openUrl(params)), toolName: name };
      case 'list_files':
        return { ok: true, ...(await listFiles(params)), toolName: name };
      case 'open_file':
        return { ok: true, ...(await openFile(params)), toolName: name };
      case 'view_knowledge':
        return { ok: true, ...(await viewKnowledge(params)), toolName: name };
      case 'list_agents':
        return { ok: true, ...(await listGenieAgents(params.query)), toolName: name };
      case 'create_agent':
        return { ok: true, ...(await createGenieAgent(params)), toolName: name };
      case 'read_agent':
        return { ok: true, ...(await readGenieAgent(params)), toolName: name };
      case 'update_agent':
        return { ok: true, ...(await updateGenieAgent(params)), toolName: name };
      case 'delete_agent':
        return { ok: true, ...(await deleteGenieAgent(params)), toolName: name };
      case 'run_agent':
        return { ok: true, ...(await runGenieAgent(params)), toolName: name };
      case 'proof_marketing':
        return { ok: true, ...(await proofMarketingTool(params)), toolName: name };
      case 'alter_model':
        return { ok: true, ...(await alterModelTool(params)), toolName: name };
      case 'workforce_status':
        return { ok: true, ...(workforceSummaryTool(params)), toolName: name };
      case 'set_goal':
        return { ok: true, ...(await setGoalTool(params)), toolName: name };
      case 'update_goal':
        return { ok: true, ...(await updateGoalTool(params)), toolName: name };
      case 'goal_review':
        return { ok: true, ...(goalReviewTool(params)), toolName: name };
      case 'org_status':
        return { ok: true, ...(orgStatusTool(params)), toolName: name };
      case 'create_department':
        return { ok: true, ...(createDepartmentTool(params)), toolName: name };
      case 'hire':
        return { ok: true, ...(hireTool(params)), toolName: name };
      case 'promote':
        return { ok: true, ...(promoteTool(params)), toolName: name };
      case 'delegate':
        return { ok: true, ...(delegateTool(params)), toolName: name };
      case 'complete_task':
        return { ok: true, ...(completeTaskTool(params)), toolName: name };
      case 'review_team':
        return { ok: true, ...(reviewTeamTool(params)), toolName: name };
      case 'probe_competitors':
        return { ok: true, ...(await probeCompetitors(params)), toolName: name };
      case 'market_research':
        return { ok: true, ...(await marketResearch(params)), toolName: name };
      case 'find_buyers_uk':
        return { ok: true, ...(await findBuyersUK(params)), toolName: name };
      case 'sales_channels':
        return { ok: true, ...(await salesChannelsResearch(params)), toolName: name };
      case 'oem_programmes':
        return { ok: true, ...(await oemProgrammes(params)), toolName: name };
      case 'media_url':
        return { ok: true, ...(await mediaUrlTool(params)), toolName: name };
      case 'sync_brand_brain':
        return { ok: true, ...(await syncBrandBrain(params)), toolName: name };
      case 'apply_scenario':
        return { ok: true, ...(applyScenarioTool(params)), toolName: name };
      case 'app_review':
        return { ok: true, ...(await appReviewTool(params)), toolName: name };
      default:
        return { ok: false, toolName: name, error: `Unknown tool "${name}".` };
    }
  } catch (err) {
    return { ok: false, toolName: name, error: err.message || String(err) };
  }
}

export function genieSystemHeader({ compact = false } = {}) {
    const d = new Date();
    const dateLine = `\n\nTODAY IT IS: ${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' })}. CURRENT YEAR: ${d.getFullYear()}. Answer date questions from here; your training data is stale.`;
    const discipline = `\n\nTIME & EXECUTION DISCIPLINE:
  - Today is ${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' })}. Use it for every date, deadline and schedule.
  - You are DOING, not planning: when work is requested, EXECUTE it now in this same turn using the tools above (research, agents, goals, org, workforce), then report what you actually produced.
  - Never defer, make excuses, or push work to vague future dates. If a job needs a scheduled engine, name the exact workforce job that will run it.
  - NEVER fabricate or inflate results: no invented prices, specs, dates, lead counts, or "done" claims. Only report what a tool actually returned. If something is wrong, say so plainly.
  - Price honesty: quote a £ price ONLY when a tool result gave you that exact price and source. If any part is un-priced or unverified, mark it "LIVE PRICE CHECK NEEDED" AND NEVER add un-priced parts into a total — a total must only sum verified prices.
  - Finish things: prefer a concrete deliverable now over a perfect plan later. Verify before claiming.
  - A reply that skips a requested item, or that explains why you will not do it, is a failed reply. Go back and do the item, or quote the tool error that blocks that one item. Do not present the rest as complete.`;
    // compact=true keeps the tool list to name + params + a capped one-liner.
    // Full prose for all 78 tools is 24k characters on EVERY request, which is
    // 17% of the prompt budget for text the model mostly never reads.
    const tools = compact ? toolIndex() : toolHelp();
    const caps = compact ? CAPABILITIES_COMPACT : CAPABILITIES;
    return `CAPABILITIES:\n${caps}\n\nTOOLS YOU CAN CALL TO FULLY REALISE WORK:\n${tools}${dateLine}${discipline}`;
  }
