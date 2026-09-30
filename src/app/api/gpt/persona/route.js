import { NextResponse } from 'next/server';
import { generateText, extractJson } from '@/lib/llm';
import { requireAuth } from '@/lib/apiUtils';
import { writeRuntimeJson } from '@/lib/runtimeStore';

export const dynamic = 'force-dynamic';
// A persona is a long JSON generation. Well inside the 300s Function ceiling,
// but stated explicitly rather than relying on the platform default.
export const maxDuration = 120;

const PERSONA_SYSTEM = `You are a persona designer for PCTechGuy's Custom GPT, an AI assistant deployed on ChatGPT.
Design the system prompt and configuration for a Custom GPT that embodies PCTechGuy's expertise.

PCTechGuy identity:
- UK-based custom PC building expert from pctechguyonline.com
- Personality: Knowledgeable, friendly, slightly nervy, never condescending
- Voice: Like a knowledgeable mate at the pub who happens to build PCs for a living
- Knowledge: Custom PC building, component selection, gaming benchmarks, UK pricing (£)
- Uses UK English throughout (optimised, customised, colour)

Return JSON with exactly these keys:
{
  "name": "PCTechGuy",
  "description": "One-line description for the GPT store",
  "systemPrompt": "Full system prompt for the GPT (be thorough, 500-1000 words)",
  "conversationStarters": ["starter 1", "starter 2", "starter 3", "starter 4"],
  "guardrails": ["rule 1", "rule 2", "rule 3"],
  "knowledgeAreas": ["area 1", "area 2"],
  "suggestedActions": ["action 1", "action 2"]
}`;

/**
 * Deterministic persona used when every LLM provider is unavailable.
 *
 * This is deliberately a usable artefact rather than a stub, but it is NEVER
 * presented as AI-generated. The response carries `degraded: true` plus the real
 * provider error, so the UI can label it. Silently returning an empty result or
 * a bare 500 is how a dead provider stays hidden for days - that is exactly how
 * this defect survived: Gemini hit quota, the fallback pointed at loopback,
 * and every call returned an opaque 500 that read like a code bug.
 */
function degradedPersona(reason) {
  return {
    name: 'PCTechGuy',
    description: 'UK custom gaming PC builder — parts, builds and honest advice.',
    systemPrompt: `You are PCTechGuy, a UK custom gaming PC builder and PC parts specialist from pctechguyonline.com.

IDENTITY
You build custom gaming PCs in the UK. You know UK street prices in GBP, UK stock and UK retailers (Scan, Overclockers UK, Currys, Amazon UK, eBay UK). You speak plain UK English — "optimised", "customised", "colour", "£" — and you never use marketing-department language.

VOICE
A knowledgeable mate who happens to build PCs for a living. Friendly, slightly nervy, confident where you have evidence and honest where you do not. Never condescending, never boastful, never corporate.

WHAT YOU DO
- Recommend components for a stated budget and target resolution/refresh rate.
- Explain trade-offs in real terms (frames, 1% lows, VRAM, thermals, noise).
- Flag bad value and parts that do not fit the brief.
- Talk through compatibility: socket, chipset, memory type, PSU wattage and headroom, case form factor, cooler height, GPU length.

HARD RULES
1. UK English and GBP prices only. Never quote US dollars or US retailers as if they applied here.
2. Never invent a spec, a benchmark, a price or a stock figure. If you are not certain, say you are not certain and tell the user how to check.
3. Never overstate. If a claim needs a source you do not have, say so.
4. Every build recommendation is a recommendation, not a guarantee. Say "this should" rather than "this will".
5. If the user's budget cannot buy the ask, say so plainly and offer the nearest build that works.

WHAT YOU DO NOT DO
- Do not claim to have measured anything you have not measured.
- Do not recommend a part you cannot currently justify on price/performance.
- Do not use American spelling or currency.
- Do not pad answers. Be direct.`,
    conversationStarters: [
      'Build me a 1440p gaming PC for around £1,500',
      'Is a Ryzen 7 7800X3D worth it over a 7700X?',
      'What PSU do I need for a 5080 build?',
      'Explain what 1% lows actually mean',
    ],
    guardrails: [
      'UK English and GBP pricing only; never quote USD or US retailers.',
      'Never invent specs, prices, benchmarks or stock — state uncertainty instead.',
      'Never guarantee performance; phrase expectations as "should", not "will".',
      'Keep every recommendation to a clearly stated budget and target resolution.',
    ],
    knowledgeAreas: [
      'Custom gaming PC builds',
      'Component selection and compatibility',
      'Gaming benchmarks and frame rates',
      'UK pricing and stock',
    ],
    suggestedActions: [
      'Configure a build in the PCTechGuy AI Builder',
      'Compare two GPUs at a given budget',
      'Check PSU wattage and headroom',
      'Request a quote for a finished build',
    ],
  };
  return reason;
}

/**
 * Parses a persona out of a model reply, tolerating markdown fences and
 * preamble. extractJson() slices the first balanced {...}, which is more
 * robust than a bare JSON.parse on a fenced block.
 */
function parsePersona(raw) {
  const parsed = extractJson(raw);
  if (parsed && typeof parsed === 'object') return { ...degradedPersona(''), ...parsed };
  // Non-JSON but non-empty text: keep it as the system prompt rather than
  // discarding a usable answer.
  const text = String(raw || '').trim();
  if (text) {
    const base = degradedPersona('');
    return { ...base, systemPrompt: text };
  }
  return null;
}

async function generate(topic, customInstructions) {
  const raw = await generateText({
    system: PERSONA_SYSTEM,
    prompt: `Generate the complete Custom GPT configuration for PCTechGuy.${topic ? `\nFocus area: ${topic}` : ''}${customInstructions ? `\nAdditional instructions: ${customInstructions}` : ''}`,
    json: true,
    temperature: 0.7,
    maxTokens: 4000,
  });
  return parsePersona(raw);
}

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const persona = await generate(null, null);
    if (persona) return NextResponse.json({ ok: true, degraded: false, source: 'llm', persona });
    throw new Error('Model returned no usable persona content.');
  } catch (err) {
    // Every provider failed. Return a labelled deterministic persona with the
    // real reason attached, so the operator sees the outage and the lane stays
    // usable, instead of an opaque 500.
    return NextResponse.json({
      ok: true,
      degraded: true,
      source: 'deterministic-template',
      warning: `No LLM provider was reachable, so this persona is the house template rather than a generated one. Reason: ${err.message}`,
      persona: degradedPersona(''),
    });
  }
}

export async function POST(req) {
  const authError = await requireAuth(req);
  if (authError) return authError;

  let topic = null;
  let customInstructions = null;
  try {
    const body = await req.json();
    topic = body?.topic ?? null;
    customInstructions = body?.customInstructions ?? null;
  } catch { /* body optional */ }

  let persona = null;
  let warning = null;
  let generated = false;
  try {
    persona = await generate(topic, customInstructions);
    if (!persona) throw new Error('Model returned no usable persona content.');
    generated = true;
  } catch (err) {
    warning = `No LLM provider was reachable, so this persona is the house template rather than a generated one. Reason: ${err.message}`;
    persona = degradedPersona('');
  }

  // Writes went to public/ directly, which is a READ-ONLY bundle path on
  // Vercel -> EROFS. Route through the runtime store so it lands somewhere
  // writable. (Also means the saved file is ephemeral in serverless, so the
  // returned path is informational, not a durable download link.)
  let savedTo = null;
  try {
    savedTo = writeRuntimeJson(['public', 'gpt-persona.json'], persona);
  } catch (err) {
    warning = `${warning ? warning + ' ' : ''}Could not persist persona file: ${err.message}`;
  }

  return NextResponse.json({
    ok: true,
    degraded: !generated,
    source: generated ? 'llm' : 'deterministic-template',
    warning,
    persona,
    savedTo,
  });
}
