/**
 * advertVisual.js — PCTG advert visual hardening.
 *
 * Simon's mandate (priority 5): PC advert images must be photo-realistic
 * "just-built, photographed" photos of a REAL gaming PC — never fictional,
 * futuristic or CGI-style renders. This module:
 *
 *  1. buildPhotoRealisticPcPrompt()  — canonical realism-first prompt template.
 *  2. hardenPrompts()                — neutralises banned sci-fi/CGI/fictional
 *                                      language and appends a strict realism
 *                                      directive + strong negative prompt.
 *
 * Used by the advert pipeline (advertJobs.js) so every PC advert image/video
 * passes brand-integrity QC before it reaches ComfyUI.
 */

// Banned "fictional/futuristic render" language. If a submitted advert prompt
// leans on these, we do NOT silently remove the whole creative idea — we
// neutralise the term and anchor the result back to a photographed real PC.
export const BANNED_VISUAL_TERMS = [
  'futuristic', 'cyberpunk', 'sci-fi', 'scifi', 'science fiction', 'alien',
  'spectral', 'hologram', 'holodeck', 'fictional', 'concept render', 'cgi',
  '3d model', 'wireframe', 'blueprint style', 'tech illustration',
  'abstract render', 'digital art', 'cinematic matte painting',
];

// Real hardware/technology that FLUX frequently renders with fantasy elements
// (glowing energy tubes, coolant pipes, transparent chips, made-up panels).
export const FANTASY_HARDWARE_TERMS = [
  'liquid cooling tubes', 'exposed coolant', 'transparent cpu', 'glass cpu',
  'plasma tubes', 'neon tubes', 'laser beams', 'glowing energy',
  'levitating components', 'holo display', 'alien tech', 'unrealistic rgb',
  'led strips everywhere', 'overkill rgb', 'light show',
];

// Strong negative prompt that kills the "fake render" look, garbled text and
// hallucinated components.
export const PHOTO_REALISM_NEGATIVES =
  '3d render, cgi, computer generated, digital painting, illustration, ' +
  'cartoon, anime, fantasy, futuristic, cyberpunk, sci-fi, hologram, glowing ' +
  'wireframe, unrealistic lighting, neon glow effects, surreal, fictional ' +
  'design, concept art, blueprint, watermark, blurry, low quality, low ' +
  'resolution, distorted, deformed, bad anatomy, ' +
  'text, words, letters, numbers, prices, labels, captions, subtitles, ' +
  'site url, url, logo, brand name, signage, typed characters, ' +
  'fake hardware, invented components, imaginary model names, nonexistent ' +
  'gpu, fictional cpu, impossible pc case, fantasy hardware, ghost components';

// No visible text / spelling artefacts — FLUX loves to bake garbled copy in.
export const TEXT_FREE_NEGATIVES =
  'text, words, letters, numbers, prices, captions, subtitles, labels, ' +
  'signage, watermark, website url, brand name, typography, writing, ' +
  'handwriting, slogans, spellings';

// Signals that a prompt describes a PC / tech to keep photo-real.
export const PC_SIGNAL =
  /pc|gaming pc|gaming rig|gaming build|custom pc|build|rig|computer|desktop|tower|case|gpu|graphics card|rtx|geforce|radeon|ryzen|core i|threadripper|nvidia|amd|intel|corsair|asus|msi|gigabyte|psu|motherboard|ram|ssd|nvme|cooler|aio|monitor|keyboard|mouse/i;

const REAL_CASE_HINTS = {
  tower: 'a full-tower ATX gaming case with a tempered-glass side panel showing the internal layout',
  mid: 'a mid-tower gaming case with a tempered-glass side panel revealing the tidy interior',
  compact: 'a compact micro-ATX gaming case with a clean tempered-glass panel',
  default: 'a modern gaming PC tower with a tempered-glass side panel',
};

/**
 * Build a canonical photo-realistic PC advert prompt.
 *
 * @param {Object} opts
 * @param {string}  opts.type   'photo' | 'video'
 * @param {string}  opts.caseHint  'tower' | 'mid' | 'compact' | custom text
 * @param {string}  opts.gpu    real GPU name, e.g. "RTX 5070 Ti"
 * @param {string}  opts.caseName  real case model, e.g. "Lian Li O11 Vision"
 * @param {string}  opts.scene  'desk' | 'studio' | 'gaming-room' | custom
 */
export function buildPhotoRealisticPcPrompt(opts = {}) {
  const kind = opts.type === 'video' ? 'video' : 'photo';
  const caseHint =
    opts.caseName || REAL_CASE_HINTS[opts.caseHint] || REAL_CASE_HINTS.default;
  const gpu = opts.gpu || 'a modern graphics card';
  const gpuPhrase = /^(a|an|the)\s/i.test(gpu) ? gpu : `a ${gpu}`;
  const scene = opts.scene || 'in a clean desk setup in a British home office';

  const base =
    `A photo-realistic photograph of a just-assembled custom gaming PC ` +
    `(${caseHint}) with ${gpuPhrase}. Natural studio lighting, no digital effects. ` +
    `Every cable neatly routed, tempered glass clean, the system looks freshly ` +
    `built and photographed by a professional tech shop ${scene}.`;

  if (kind === 'video') {
    return (
      base +
      ` Slow cinematic pan around the PC, shallow depth of field, handheld-style ` +
      `real footage look, photoreal, 4k camera footage, no text, no HUD, no ` +
      `fictional elements.`
    );
  }

  return (
    base +
    ` Photographed on a real camera, sharp focus, realistic materials and ` +
    `reflections, no text, no HUD, no fictional or futuristic elements.`
  );
}

/**
 * Neutralise banned fictional/futuristic language in a user-supplied prompt
 * and anchor it to a photographed real PC.
 *
 * @param {string | undefined} prompt
 * @returns {{ prompt: string, original: string, changed: boolean, hits: string[] }}
 */
export function hardenPrompts(prompt) {
  const original = String(prompt || '').trim();
  const hits = [];
  let text = original;

  for (const term of [...BANNED_VISUAL_TERMS, ...FANTASY_HARDWARE_TERMS]) {
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    if (re.test(text)) {
      hits.push(term);
      text = text.replace(re, 'realistic');
    }
  }

  return {
    prompt: text,
    original,
    changed: hits.length > 0,
    hits,
  };
}

/**
 * Compose the final hardened prompt + negatives for a PC advert visual.
 *
 * @param {Object} opts  same as buildPhotoRealisticPcPrompt()
 * @param {string} [opts.customPrompt]  raw user-provided advert prompt, if any
 * @returns {{ prompt: string, negative: string }}
 */
export function composePcAdvertVisual(opts = {}) {
  const sanitized = sanitizeTechSpecs(opts.customPrompt);
  const { prompt: hardened, hits } = hardenPrompts(sanitized);
  let prompt = promptText(opts, hardened);

  // Attach a realism directive unless the prompt is already clearly photographic.
  if (!/photoreal|photo-real|photograph|camera shot|real camera|just.?a?.?built/i.test(prompt)) {
    prompt +=
      ' Ensure this is a photo-realistic photograph of a real, freshly built ' +
      'gaming PC — never a fictional, futuristic or CGI render.';
  }

  return {
    prompt,
    negative: PHOTO_REALISM_NEGATIVES,
    changed: hits.length > 0,
    hits,
  };
}

function promptText(opts, hardened) {
  const canonical = buildPhotoRealisticPcPrompt(opts);
  if (opts.customPrompt && hardened.length) {
    // Blend the user's creative direction with the realism anchor so we keep
    // their intent but never lose the photographed-real-PC guarantee.
    return `${hardened} ${canonical}`;
  }
  return canonical;
}

/**
 * Strip technical spec-lists and component model names out of an image prompt.
 *
 * Image models cannot draw real product names — "AMD Ryzen 7 7500X3D", "Vector
 * V100 case", "Lian Li Galahad II" etc. get rendered as invented "future"
 * hardware and garbled lettering. We keep the *visual essence* of the scene
 * but describe components generically (triple-fan GPU, sided case, AIO cooler).
 *
 * @param {string|undefined} prompt
 * @returns {string} prompt with spec/model noise removed
 */
export function sanitizeTechSpecs(prompt) {
  let t = String(prompt || '').trim();
  if (!t) return t;
  // Detect spec-list / build-summary prompts: these are useless to an image
  // model (it can't draw "7500X3D" or "Vector V100") and actively cause
  // hallucinated hardware + garbled lettering. We keep ONLY true visual
  // scene language and let the canonical realism anchor do the rest.
  const SPEC_LIST_SIGNAL =
    /build featuring|\d+\s?(gb|tb|mb|k)\b|\b(psu|ram|ssd|hdd|nvme|m\.2|ddr[45])\b|\b(750w|850w|650w)\b|\bfeatur(es|ing)\b.*\b(case|gpu|ram|cpu)\b/i;
  if (SPEC_LIST_SIGNAL.test(t)) {
    // Preserve genuine scene words (desk, studio, room, battlestation, RGB,
    // moody, dark, clean) so we don't lose the creative intent entirely.
    const sceneWords = [
      /\b(desk|office|studio|gaming room|battlestation|room|setup|environment)\b/gi,
      /\b(clean|tidy|minimal|modern|professional|moody|dark|dramatic|custom)\b/gi,
      /\b(rgb|lighting|illuminated|neatly|black|white)\b/gi,
      /\b(just assembled|freshly built|hand[- ]?built|assembled|built)\b/gi,
      /\b(photograph|camera|photo|product shot|close[- ]?up|wide shot)\b/gi,
    ];
    const kept = sceneWords
      .flatMap((re) => String(t).match(re) || [])
      .map((w) => w.toLowerCase())
      .filter((w, i, a) => a.indexOf(w) === i);
    const scene = kept.join(', ');
    return scene ? `A photo of a real custom gaming PC, ${scene}.` : 'A photo of a real custom gaming PC';
  }

  // Non-spec creative prompts: just scrub brand/model tokens that the model
  // would try to draw as text.
  t = t
    .replace(/\b\d+\s?(gb|tb|mb|k)\b/gi, '')
    .replace(/[A-Za-z0-9-]*\b(turbo|xt|ti|super|strix|rog|tuf|aorus|vision|founders? edition)\b/gi, ' ')
    .replace(/[A-Za-z0-9-]*\b(ryzen|core i|galahad|kraken|liquid freezer|o11|meshify|torrent|fractal|corsair|thermaltake|deepcool|phanteks|lian li|nzxt|be quiet|antec|silverstone|radeon|geforce|cape)\b([a-z0-9 ]{0,8})?/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (t.length < 12) {
    return 'A photo of a real, freshly built custom gaming PC';
  }
  return t;
}

/**
 * General-purpose realism hardening for ANY PC/tech image or video prompt —
 * used by the Genie tools (create_image, create_video, generatePostMedia) and
 * the advert pipeline so every generation path enforces the same brand gate.
 *
 * @param {string|undefined} prompt  raw prompt (possibly LLM-generated)
 * @param {Object} [opts]
 * @param {string}  [opts.type]      'photo' | 'video'
 * @param {string}  [opts.scene]     scene override
 * @param {string}  [opts.gpu]       real GPU name
 * @param {string}  [opts.caseName]  real case model
 * @returns {{ prompt: string, negative: string, changed: boolean, hits: string[] }}
 */
export function hardenPcPrompt(prompt, opts = {}) {
  if (!prompt || !PC_SIGNAL.test(String(prompt))) {
    return {
      prompt: String(prompt || '').trim(),
      negative: '',
      changed: false,
      hits: [],
    };
  }
  // 0. Remove spec-lists / invented model names BEFORE anything else so the
  //    image model never hallucinates fictional hardware or garbled lettering.
  let text = sanitizeTechSpecs(prompt);
  const hits = [];
  // 1. Neutralise banned/fantasy language.
  for (const term of [...BANNED_VISUAL_TERMS, ...FANTASY_HARDWARE_TERMS]) {
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    if (re.test(text)) {
      hits.push(term);
      text = text.replace(re, 'realistic');
    }
  }

  // 2. Anchor to a photographed, real PC build if not already photographic.
  const anchor = buildPhotoRealisticPcPrompt({
    type: opts.type === 'video' ? 'video' : 'photo',
    caseName: opts.caseName || '',
    gpu: opts.gpu || '',
    scene: opts.scene || 'a clean desk setup in a British home office',
  });
  if (!/photoreal|photo-real|photograph|camera shot|real camera|just.?a?.?built|photographed/i.test(text)) {
    // Append the anchor — but keep the user's core scene/idea in front.
    text = text.length > anchor.length ? `${text} ${anchor}` : `${anchor} ${text}`;
  }

  // 3. Append a strict realism + no-text + no-fake-hardware directive.
  text +=
    ' This must be a photo-realistic photograph of a real, freshly built ' +
    'gaming PC with real components that exist on the market today. ' +
    'No fictional, futuristic or CGI elements. No visible text, words, ' +
    'letters, numbers, prices, logos or brand marks anywhere in the image.';

  return {
    prompt: text,
    negative: PHOTO_REALISM_NEGATIVES,
    changed: hits.length > 0,
    hits,
  };
}
