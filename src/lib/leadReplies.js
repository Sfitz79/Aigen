/**
 * leadReplies.js — auto-reply engine for buyer-intent leads.
 *
 * Turns a raw lead message ("looking for a gaming pc for my son, budget 1700",
 * "my pc is running slow", "low fps on games") into an instant, on-brand reply:
 *
 *   - BUILD intent  -> asks the AI Builder (pc-builder /api/build/recommend)
 *                      for a REAL system and replies with the component names
 *                      + ONE complete all-in price (mandate: no per-part prices).
 *   - PERFORMANCE   -> replies with PCTG System Optimizer Pro (Standard GBP 30
 *                      / PRO GBP 50 + add-ons) and a CTA.
 *   - generic buyer -> returns null so the caller falls back to the LLM pitch.
 *
 * All output is ASCII-safe (GBP not the £ symbol) so replies never mojibake.
 */

import { CONFIG } from './config.js';
import { asciiSafe } from './text.js';

const CATEGORY_LABELS = {
  cpu: 'CPU',
  cooler: 'Cooler',
  motherboard: 'Motherboard',
  gpu: 'GPU',
  ram: 'RAM',
  storage: 'Storage',
  psu: 'PSU',
  case: 'Case',
};

function builderBase() {
  if (process.env.PC_BUILDER_LOCAL === '1') return 'http://127.0.0.1:8124';
  return CONFIG.pcBuilderUrl || CONFIG.pcBuilderFallbackUrl || 'https://pctechguy.app';
}

const NUMBER_WORDS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, thousand: 1000,
};

/** Convert a small number phrase like "two thousand" / "three hundred" to digits. */
function wordNumberToDigits(phrase) {
  const m = /^([a-z]+)\s*(hundred|thousand)$/i.exec(String(phrase || '').trim());
  if (!m) return null;
  const a = NUMBER_WORDS[m[1].toLowerCase()];
  const b = NUMBER_WORDS[m[2].toLowerCase()];
  if (!a || !b) return null;
  return a * b;
}

function extractBudget(message) {
  const m = String(message || '').replace(/,(\d{3})/g, '$1');
  const budgetWord = /budget\s*(?:is|of|around|about)?\s*[£$]?\s?(\d{3,6})/i.exec(m);
  const withSym = /(?:£|\$|gbp)\s?(\d{2,6})/i.exec(m);

  // "budget around two thousand" / "about three hundred" / "three hundred quid"
  const wordPhrase = /(?:budget|around|about|under|of)\s+([a-z]+\s+(?:hundred|thousand))/i.exec(m)
    || /(?:^|\s)([a-z]+\s+(?:hundred|thousand))\b/i.exec(m);
  const wordNum = wordPhrase ? wordNumberToDigits(wordPhrase[1]) : null;

  // Prefer explicit budget/currency hints and word-numbers. Only fall back
  // to a bare number when it is NOT a year (raw MIME envelopes carry the
  // current year, which gets quoted as e.g. £2,026) and NOT phone/tel digits
  // (lead messages often begin with a number like "07123...").
  let raw = 0;
  for (const candidate of [budgetWord?.[1], withSym?.[1], wordNum]) {
    if (!candidate) continue;
    const num = Number(candidate);
    if (!num || Number.isNaN(num)) continue;
    raw = num;
    break;
  }
  if (!raw) {
    const plain = /(?:^|\s)(\d{3,6})\b/i.exec(m)?.[1];
    if (plain && !/^(?:19|20)\d{2}$/.test(plain) && !/^0/.test(plain)) raw = Number(plain);
  }
  if (!raw || Number.isNaN(raw)) return 0;
  return Math.min(10000, Math.max(300, raw));
}

function extractResolution(message) {
  const m = String(message || '').toLowerCase();
  if (/\b4k\b|2160p/.test(m)) return '4K';
  if (/\b1080p\b/.test(m)) return '1080P';
  if (/\b1440p\b|\b2k\b/.test(m)) return '1440P';
  return '1440P';
}

function extractPurpose(message) {
  const m = String(message || '').toLowerCase();
  if (/\bstream/i.test(m) || /\b(obs|twitch|youtube)\b/.test(m)) return 'streaming';
  if (/\bedit/i.test(m) || /\bvideo|photoshop|premiere|da vinci\b/.test(m)) return 'editing';
  if (/\bwork\b|office|business|professional/.test(m)) return 'work';
  return 'gaming';
}

/**
 * Inbound SOLICITATIONS: people who replied to our own prospecting and are
 * selling TO us rather than buying from us.
 *
 * This was a real blind spot, found by reading the three items the quality gate
 * was refusing to clear rather than by a failing test. classifyLeadIntent only
 * ever asked "does this message want a PC?", so a vendor pitch was scored by
 * whichever generic word it happened to contain. One real pitch was tagged
 * `kind: buyer` because the sender opened with "I came across Best in Gaming
 * business in the Uk" and "best" is a buyer signal. All three had a staged
 * auto-reply whose opening line was "Hey Sophia, thanks for reaching out!" -
 * which would have gone to a spammer selling review management, a supplier
 * asking for a target city, and a B2B growth agency, in one batch.
 *
 * Matching is deliberately narrow. A false positive costs a real buyer an
 * instant reply and leaves them in the inbox for a human, which is survivable. A
 * false negative auto-replies to a spammer, which is the thing the 100% 5-star
 * reputation cannot survive - so this fails closed, but only on phrases no
 * genuine PC buyer writes.
 *
 * Shared by classifyLeadIntent (so it is never staged) and classifyJunk (so
 * anything already staged is skipped with this reason rather than the vaguer
 * "MIME boundary"), because two gates with separate word lists drift apart and
 * that drift is how these three got through in the first place.
 */
const SOLICITATIONS = [
  [
    /\b(?:building\s+your\s+(?:company|business)\s+(?:its\s+own|an?)|we\s+(?:build|create|offer|sell)\s+(?:your\s+(?:company|business)\s+)?(?:an?\s+)?(?:own\s+)?)\s*AI\s+(?:concierge|chatbot|receptionist|assistant)\b/i,
    'AI service vendor solicitation - selling to us, not a PC buyer',
  ],
  [
    /(negative|bad|poor|fake)\s+(google\s+)?reviews?|review\s+(removal|takedown|management|cleanup)|manage\s+(your\s+)?(negative\s+)?(google\s+)?reviews|online\s+reputation|reputation\s+management|boost\s+(your\s+)?(online\s+)?(perception|reputation)|no\s+win,?\s*no\s+fee/i,
    'review/reputation management vendor — selling to us, not a PC buyer',
  ],
  [
    /\b(wholesale|wholesaler|supplier|suppliers|distributor|manufacturer|manufacturing|minimum\s+order|\bmoq\b|price\s*list|send\s+me\s+(your|the|my)\s+target\s+city)\b/i,
    'supplier/price-list solicitation — selling to us, not a PC buyer',
  ],
  [
    /(we\s+(could|can|will|would)\s+help\s+(your|our)\s+business|we\s+help\s+(businesses|companies|brands|organisations|organizations)|grow\s+your\s+(business|revenue|brand)|increase\s+your\s+(revenue|sales|leads)|double\s+your\s+(revenue|sales))/i,
    'B2B growth solicitation — selling to us, not a PC buyer',
  ],
  [
    /\b(seo|serp|pay\s?per\s?click|ppc|google\s+ads|facebook\s+ads|web\s?site\s+design|web\s?design|web\s?development|lead\s+generation|marketing\s+agency|digital\s+marketing)\b/i,
    'marketing/web vendor solicitation — selling to us, not a PC buyer',
  ],
];

/**
 * @returns {{ solicitation: boolean, reason?: string }}
 */
export function classifySolicitation(message) {
  const m = String(message || '');
  if (!m.trim()) return { solicitation: false };
  for (const [pattern, reason] of SOLICITATIONS) {
    if (pattern.test(m)) return { solicitation: true, reason };
  }
  return { solicitation: false };
}

/**
 * Classify a lead message.
 * @returns {{ intent: 'build'|'perf'|'buyer'|null, budget: number, purpose: string, resolution: string, perfHint: string|null, solicitation?: string }}
 */
export function classifyLeadIntent(message) {
  const m = String(message || '');

  // Before every other signal. A vendor pitch can contain "best", "price" or
  // "budget" without being a buyer, so asking the buyer questions first is what
  // produced the three mis-tagged items.
  const solicitation = classifySolicitation(m);
  if (solicitation.solicitation) {
    return {
      intent: null,
      budget: 0,
      purpose: 'gaming',
      resolution: '1440P',
      perfHint: null,
      solicitation: solicitation.reason,
    };
  }


  const buildSignal =
    /(looking for|want(?:ing)? to (buy|build|get|upgrade)|need(?: a| new)? (?:complete |custom |gaming )?pc|build (me|a pc|us)|pc for (my son|my child|gaming|my nephew)|first (gaming )?pc|new (gaming )?pc|rig for|budget|price|under \u00a3|under \$|recommend|best (gaming )?pc|put together|buying a pc|good deal|worth it)/i.test(
      m
    );

  const perfSignal =
    /running slow|slow pc|slow computer|low fps|fps drop|lags|lagging|stuttering|stutter|slow down|speed up|clean (up )?(my|the) pc|my pc is slow|high cpu|overheating|thermal|freezing|freezes|sluggish|couldn't run|cant run|won't run|bad performance|boost (my )?(pc|fps|performance)/i.test(
      m
    );

  if (buildSignal) {
    return {
      intent: 'build',
      budget: extractBudget(m),
      purpose: extractPurpose(m),
      resolution: extractResolution(m),
      perfHint: null,
    };
  }

  if (perfSignal) {
    return {
      intent: 'perf',
      budget: 0,
      purpose: 'gaming',
      resolution: '1440P',
      perfHint: /low fps|fps drop|stutt/.test(m) ? 'fps' : /overheat|thermal/.test(m) ? 'thermal' : 'slowness',
    };
  }

  // Generic buyer terms (must not match pure perf questions like "help me").
  if (/(looking for|need|help me|recommend|best|budget|price|offer|discount)/i.test(m) && m.length > 18) {
    return { intent: 'buyer', budget: extractBudget(m), purpose: 'gaming', resolution: '1440P', perfHint: null };
  }

  return { intent: null, budget: 0, purpose: 'gaming', resolution: '1440P', perfHint: null };
}

/**
 * Ask the AI Builder for a real system.
 * @returns {Promise<object>} { components: [{category,id,name}], total, delivery, all_in_total, remaining, complete, rationale, source }
 */
export async function fetchBuilderBuild({ budget = 0, purpose = 'gaming', resolution = '1440P', pick = 'auto' } = {}) {
  const url = `${builderBase()}/api/build/recommend`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Genie-Token': CONFIG.builderGenieToken || '',
    },
    body: JSON.stringify({ budget, purpose, resolution, pick }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Builder API ${res.status}: ${body.slice(0, 200)}`);
  }

  const data = await res.json();
  return data.build || null;
}

/**
 * Compose a WhatsApp-style reply listing a real build with ONE all-in price.
 */
export async function createBuildReply({ message = '', budget = 0, purpose = 'gaming', resolution = '1440P' } = {}) {
  const effectiveBudget = budget || extractBudget(message);
  const effectivePurpose = purpose || extractPurpose(message);
  const effectiveResolution = resolution || extractResolution(message);

  let build;
  try {
    build = await fetchBuilderBuild({
      budget: effectiveBudget,
      purpose: effectivePurpose,
      resolution: effectiveResolution,
      pick: effectiveBudget > 0 ? 'auto' : 'ideal',
    });
  } catch (error) {
    return { ok: false, error: String(error?.message || error), build: null };
  }

  if (!build || !Array.isArray(build.components) || build.components.length === 0) {
    return { ok: false, error: 'No build available from the AI Builder.', build: null };
  }

  const lines = build.components
    .filter((c) => c && c.name)
    .map((c) => `${CATEGORY_LABELS[c.category] || c.category}: ${c.name}`);

  const price = Number(build.all_in_total || build.total || 0).toLocaleString('en-GB', {
    maximumFractionDigits: 2,
  });

  const budgetLine = effectiveBudget
    ? `Based on your budget of around GBP ${effectiveBudget.toLocaleString('en-GB')}:`
    : 'Here is a system that hits the sweet spot right now:';

  const linesOut = [lines.join('\n')];

  if (build.apu_warning) {
    linesOut.push(
      '',
      'Note: this build uses a CPU with built-in graphics (no dedicated GPU card). It plays e-sports and everyday titles fine; for heavier AAA games we can add a graphics card to the quote.',
    );
  }

  if (build.explanation) {
    linesOut.push('', asciiSafe(build.explanation));
  }

  const reply = [
    `Hey${budget ? '' : ' — saw your message'}. ${budgetLine}`,
    '',
    ...linesOut,
    '',
    `ONE complete price: GBP ${price} all-in (parts, build, burn test, warranty and UK delivery) — no hidden extras.`,
    '',
    'Want photos of the finished rig or to tweak any part? Reply "pc" and we will sort it.',
  ].join('\n');

  return { ok: true, reply: asciiSafe(reply), build };
}

/**
 * Compose the PCTG System Optimizer Pro reply for slow / low-FPS questions.
 */
export function createOptimizerReply() {
  const reply = [
    'If your PC is running slow (or FPS is dropping), give it a proper tune-up first.',
    '',
    'PCTG System Optimizer Pro cleans, tunes and speeds up Windows - the same service we run on every machine we build:',
    'Standard: GBP 30',
    'PRO: GBP 50 (add-ons GBP 10-25)',
    '',
    'Reply "optimize" and we will send the setup link, or come back for a full health check if it is a hardware issue.',
  ].join('\n');

  return { ok: true, reply: asciiSafe(reply) };
}

/**
 * Compose a public, low-key intro comment for a forum post (Reddit thread etc).
 * No links, no prices, no spam — just an offer of real help + a pointer to the
 * profile so the thread stays useful and the 5-star reputation stays safe.
 */
export function createIntroComment() {
  const reply = [
    'Hi! We would be more than happy to help you get the best system you can for your budget and needs.',
    '',
    'We build custom PCs to order in the UK at one all-in price (parts, build, burn test, warranty - no hidden extras).',
    'Feel free to reach out to us - more details on our profile.',
  ].join('\n');
  return { ok: true, reply: asciiSafe(reply) };
}

/**
 * Route a lead message to the right instant reply.
 * Build intent -> real build from the AI Builder; perf intent -> Optimizer;
 * generic buyer -> null (caller falls back to the LLM pitch).
 */
export async function createSmartReply(message) {
  const intent = classifyLeadIntent(message);
  if (!intent || !intent.intent) return { ok: true, intent: null, reply: null };

  if (intent.intent === 'build') {
    const res = await createBuildReply({ message, budget: intent.budget, purpose: intent.purpose, resolution: intent.resolution });
    return { ok: res.ok, intent: 'build', reply: res.reply || null, error: res.error, build: res.build };
  }

  if (intent.intent === 'perf') {
    const res = createOptimizerReply();
    return { ok: true, intent: 'perf', reply: res.reply, perfHint: intent.perfHint };
  }

  return { ok: true, intent: 'buyer', reply: null };
}

export default { classifyLeadIntent, createSmartReply, createBuildReply, createOptimizerReply, fetchBuilderBuild, createIntroComment };