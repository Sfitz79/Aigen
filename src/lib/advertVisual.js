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
  tower: 'a full-tower ATX gaming case with a tempered-glass side panel angled so the graphics card, motherboard, RAM and CPU cooler are clearly visible inside',
  mid: 'a mid-tower gaming case with a tempered-glass side panel angled to reveal the internal components - graphics card, motherboard, RAM and cooler - inside',
  compact: 'a compact micro-ATX gaming case with a tempered-glass panel clear enough to see the graphics card and motherboard inside',
  default: 'a modern gaming PC tower with a tempered-glass side panel showing the complete internal build with the graphics card, motherboard, RAM and CPU cooler clearly visible inside',
};

// Curated, honest visual traits for the products and product classes the AI
// Builder most often renders. These let the image model draw the *real* layout
// (which it cannot name) instead of inventing a generic fantasy tower.
export const TRUE_PRODUCT_TRAITS = {
  case: {
    default: 'a mid-tower ATX case with a tempered-glass side panel angled so the graphics card, motherboard, RAM sticks and CPU cooler are clearly visible inside, clean airflow-oriented front',
    'fractal meshify': 'a Fractal Design Meshify-style mid-tower with a mesh front panel, tempered-glass side showing the graphics card and motherboard inside, and clean cable routing',
    'fractal north': 'a Fractal North-style mid-tower with a wood-slat front panel and a tempered-glass side panel revealing the internal components inside',
    'corsair 4000d': 'a Corsair 4000D-style mid-tower with airflow mesh front, tempered-glass side showing the graphics card and motherboard inside, and spacious interior',
    'corsair 5000d': 'a Corsair 5000D-style mid-tower with airflow front, tempered-glass side revealing the internal components, and generous internal space',
    'lian li o11': 'a Lian Li O11-style dual-chamber mid-tower with a full tempered-glass front and side, designed to show the graphics card, motherboard and clean vertical layout inside',
    'nzxt h': 'an NZXT H-series style mid-tower with a clean solid front, tempered-glass side showing the graphics card and motherboard inside, and minimalist aesthetic',
    'deepcool cg': 'a DeepCool CG-style mid-tower with a solid front panel and tempered-glass side revealing the internal components',
    'antec nx': 'an Antec NX-style mid-tower with a mesh front and tempered-glass side showing the graphics card inside',
    'phanteks': 'a Phanteks-style mid-tower with a mesh front panel and tempered-glass side revealing the internal components',
    'montech air': 'a Montech AIR-style mid-tower with a full mesh front and tempered-glass side showing the graphics card and motherboard inside',
    'be quiet pure base': 'a silent-focused be quiet! Pure Base style tower with a solid front, brushed finish and tempered-glass side showing the internal components',
    'fractal torrent': 'a Fractal Design Torrent-style case with a prominent twin-front-fan open grill design and tempered-glass side angled to show the graphics card, CPU cooler and motherboard inside',
    'thermaltake': 'a Thermaltake-style mid-tower with tempered-glass side showing the graphics card and motherboard inside',
    'msi mag': 'an MSI MAG-style mid-tower with airflow front and tempered-glass side revealing the internal components',
    'gigabyte': 'a Gigabyte-style mid-tower with a mesh front and tempered-glass side showing the graphics card inside',
  },
  gpu: {
    default: 'a modern triple-fan graphics card with a matte shroud',
    'founders': 'a sleek two-fan founders-edition-style graphics card with a clean aluminium shroud',
    'dual': 'a compact dual-fan graphics card with a matte shroud',
    'strix': 'an ASUS ROG Strix-style graphics card with triple fans and a subtly complex shroud',
    'tuf': 'an ASUS TUF-style graphics card with triple fans and a blocky, industrial matte shroud',
    'msi gaming': 'an MSI Gaming-style graphics card with triple fans and a red-accented shroud',
    'msi gaming x': 'an MSI Gaming X-style graphics card with triple fans',
    'zotac': 'a Zotac-style graphics card with triple fans and a compact shroud',
    'gigabyte gaming': 'a Gigabyte Gaming-style graphics card with triple fans',
    'sapphire pulse': 'a Sapphire Pulse-style graphics card with dual fans and a clean shroud',
    'sapphire nitro': 'a Sapphire Nitro+ style graphics card with triple fans and a taller shroud',
    'powercolor red devil': 'a PowerColor Red Devil-style graphics card with triple fans and a bold shroud',
    'xfx': 'an XFX-style graphics card with triple fans and a stepped shroud',
    'inno3d': 'an Inno3D-style graphics card with dual or triple fans and a simple shroud',
    'palit': 'a Palit-style graphics card with dual fans and a rounded shroud',
    'evga': 'an EVGA-style graphics card with dual fans and a clean black shroud',
  },
  cooler: {
    default: 'an air-cooled build with a modest tower cooler',
    'aio': 'a clean all-in-one liquid cooler with a 240mm or 360mm radiator and matching fans',
    'noctua dh15': 'a large dual-tower Noctua-style air cooler with twin 140mm fans and brown fans',
    'be quiet dark rock': 'a steep twin-tower dark-finned air cooler',
    'deepcool ak': 'a compact single-tower air cooler with a black heatsink',
    'deepcool ls': 'an all-in-one liquid cooler with a round display pump head',
    'corsair icue': 'an all-in-one liquid cooler with a circular LED pump head',
    'nzxt kraken': 'an all-in-one liquid cooler with an angled ring pump head',
    'lian li galahad': 'an all-in-one liquid cooler with a clean pump head and white/black fans',
  },
};

// Fetch-safe (no fs) import guard: the browser Studio build must not try to read
// the scout state file directly; the API layer injects traits instead.
const TRAITS_CHUNK_RE = /(^|[^a-z0-9])(case|gpu|cooler)[^a-z0-9]/i;

export function lookupTrueProductTraits(partName, registry = {}) {
  const n = normForTraits(partName);
  if (!n) return null;
  const fromRegistry = registry[n];
  if (fromRegistry) return fromRegistry;
  if (TRAITS_CHUNK_RE.test(partName)) {
    const cat = (partName.match(TRAITS_CHUNK_RE) || [])[2].toLowerCase();
    const table = cat === 'case' ? TRUE_PRODUCT_TRAITS.case : cat === 'gpu' ? TRUE_PRODUCT_TRAITS.gpu : TRUE_PRODUCT_TRAITS.cooler;
    for (const key of Object.keys(table)) {
      if (n.includes(key)) return table[key];
    }
    return table.default;
  }
  return null;
}

function normForTraits(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Build a "true to product" build-mockup prompt from the actual build's part
 * list. The image model cannot draw real product names, so we translate each
 * real part into its honest visual layout (case form factor + panel + fans,
 * GPU cooler/dual-or-triple fan shroud, tower/AIO cooler). Anything with no
 * match degrades to a tasteful generic description — never an invented product.
 *
 * @param {Object} [opts]
 * @param {Object} opts.parts   { case, gpu, cpu, cooler, ram, motherboard, psu } real names
 * @param {Object} [opts.traits] registry overrides: { "case": "...", "gpu": "..." }
 * @param {string}  [opts.scene]
 * @param {boolean} [opts.anchoredCase] true when the image is refined FROM a real
 *                      photo of this exact case — tells the model to keep the
 *                      outer case shell exactly as photographed and only
 *                      refresh the interior with category-level realistic parts.
 * @returns {string} hardened, photo-real true-to-product mockup prompt
 */
export function buildTrueToProductPrompt({ parts = {}, traits = {}, scene = 'a clean desk setup in a British home office', anchoredCase = false } = {}) {
  const scenePhrase = String(scene || '').trim();

  const caseDesc = stripArticle(lookupTrueProductTraits(parts.case || '', traits.case ? { 'case': traits.case } : {}) || 'a modern gaming tower');
  const gpuDesc = stripArticle(lookupTrueProductTraits(parts.gpu || '', traits.gpu ? { 'gpu': traits.gpu } : {}) || TRUE_PRODUCT_TRAITS.gpu.default);
  const coolerTrait = lookupTrueProductTraits(parts.cooler || '', traits.cooler ? { 'cooler': traits.cooler } : {});
  const liquid = /liquid|all-in-one|aio|round|display|pump head/i.test(coolerTrait || '') || /aio|liquid|icue|kraken|galahad|deepcool ls/i.test(String(parts.cooler || ''));
  const coolerDesc = coolerTrait || TRUE_PRODUCT_TRAITS.cooler.default;
  const coolerPhrase = liquid
    ? `a liquid-cooling block seated over the CPU with clear tubes${/(240mm|360mm|radiator|matching fans)/i.test(coolerTrait) ? ' and a neatly mounted radiator' : ''}`
    : `a CPU cooler seated over the processor`;
  const ramPhrase = /(32|64) ?gb/i.test(String(parts.ram || '')) ? 'RGB memory sticks seated with clean, evenly-spaced slots' : '';
  const psuPhrase = uniquePsuPhrase(parts.psu) || 'a correctly seated modular power supply with cleanly routed cables at the base';
  const gpuPhrase = gpuDesc;
  const casePhrase = caseDesc;

  // Hybrid GPU/photo anchor: when refining from a real photo of THIS case, keep
  // the outer shell/tower exactly as photographed — never swap the case — and
  // only repopulate the interior with the generalised realistic parts listed.
  const anchorClause = anchoredCase
    ? `Preserve the outer case shell, tower and exterior exactly as in the reference photograph — it is the exact case for this build. `
    : '';

  const internals = [
    `the ${gpuPhrase} with its illuminated brand lettering`,
    coolerPhrase,
    ramPhrase,
    'a standard ATX motherboard',
    psuPhrase,
  ].filter(Boolean).join(', ');

  const selectedParts = Object.entries(parts)
    .filter(([, name]) => typeof name === 'string' && name.trim())
    .map(([category, name]) => `${category}: ${name.trim()}`)
    .join('; ');

  const prompt =
    `A professional studio product photograph of a fully assembled custom desktop gaming PC, ` +
    `shot inside a ${casePhrase} chassis. ` +
    `Through the large clear tempered-glass side panel facing the camera, the completed internal ` +
    `build is fully visible and sharply lit: ${internals}. The exact selected component models are ` +
    `${selectedParts || 'the supplied build specification'}. ` +
    `Show them installed in their correct positions: GPU seated in the motherboard PCIe slot, ` +
    `CPU under its selected cooler, RAM in the DIMM slots, storage installed, and PSU fitted in ` +
    `the lower shroud with cleanly routed cables. Keep the side panel transparent and reflections subtle; ` +
    `do not hide the interior, use a solid side panel, show an empty case or place loose parts outside it. ` +
    `pristine cable management, practical airflow, premium build quality, every internal component ` +
    `realistic, correct and properly sized inside the case. ` +
    `${anchorClause}Natural soft studio lighting, crisp commercial storefront aesthetic, ` +
    `photoreal product shot, sharp focus, realistic materials and reflections${scenePhrase ? `, ${scenePhrase}` : ''}. ` +
    `No fictional, futuristic or CGI elements. No visible text, words, letters, numbers, ` +
    `prices or logos anywhere in the image. Photographed on a real camera.`;

  return prompt;
}

function stripArticle(s) {
  return String(s || '').replace(/^(?:a|an|the)\s+/i, '').trim();
}

function uniquePsuPhrase(psu) {
  const name = String(psu || '').toLowerCase();
  if (/(850|1000|1200)/.test(name)) return 'a correctly seated 850W-or-higher modular power supply';
  return null;
}

// Explicit negatives for mockups: ban invented cases, fans and internal parts.
export const MOCKUP_NEGATIVES =
  PHOTO_REALISM_NEGATIVES +
  ', invented pc case, fictional case model, nonexistent computer case, ' +
  'fantasy fans, glowing fans, animated rgb fans, made up internal components, ' +
  'imaginary motherboard, fake graphics card, nonexistent gpu design, ' +
  'exaggerated air cooler, oversized heatsink, toy-like computer, model toy, ' +
  'plastic toy, miniature, diorama';

/**
 * Hardens a build-mockup prompt using the parts-intel render-traits registry,
 * so the rendered product matches the real case/GPU/cooler layout instead of an
 * invented tower. Falls back gracefully when no traits match.
 *
 * @param {string}          prompt   the mockup prompt (may already be true-to-product text)
 * @param {Object}          traits   { normalizedPartName: {imageHint} } from the scout state
 * @param {Object} [opts]   { parts: { case, gpu, cooler }, scene }
 * @returns {{ prompt: string, negative: string, changed: boolean, traitsUsed: string[] }}
 */
export function hardenBuildMockupPrompt(prompt, traits = {}, opts = {}) {
  const parts = opts.parts || {};
  const registry = {};
  for (const key of Object.keys(traits || {})) {
    const v = traits[key];
    if (!v) continue;
    const hint = typeof v === 'string' ? v : v?.imageHint;
    if (hint) registry[key] = hint;
  }
  // Resolve each part against the registered traits by normalised match.
  const find = (name) => {
    const n = normForTraits(name);
    if (!n) return null;
    if (registry[n]) return registry[n];
    const keys = Object.keys(registry);
    for (const k of keys) {
      if (n.includes(k) || k.includes(n)) return registry[k];
    }
    return null;
  };
  const cs = find(parts.case);
  const gp = find(parts.gpu);
  const cl = find(parts.cooler);

  const localTraits = {};
  if (cs) localTraits.case = cs;
  if (gp) localTraits.gpu = gp;
  if (cl) localTraits.cooler = cl;

  const rebuilt = buildTrueToProductPrompt({ parts, traits: localTraits, scene: opts.scene });
  const traitsUsed = [cs && 'case', gp && 'gpu', cl && 'cooler'].filter(Boolean);

  return {
    prompt: rebuilt,
    negative: MOCKUP_NEGATIVES,
    changed: traitsUsed.length > 0,
    traitsUsed,
  };
}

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
    `(${caseHint}) with ${gpuPhrase}. The tempered-glass side panel is angled so the ` +
    `internal components - graphics card, motherboard, RAM sticks and CPU cooler - ` +
    `are clearly visible inside the case. Natural studio lighting, no digital effects. ` +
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
