import { NextResponse } from 'next/server';
import { generateText } from '@/lib/llm';
import { requireAuth } from '@/lib/apiUtils';
import fs from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';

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

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const raw = await generateText({
      system: PERSONA_SYSTEM,
      prompt: 'Generate the complete Custom GPT configuration for PCTechGuy.',
      json: true,
      temperature: 0.7,
      maxTokens: 4000,
    });

    let data;
    try {
      data = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw;
    } catch {
      data = { name: 'PCTechGuy', description: 'UK PC building expert', systemPrompt: raw, conversationStarters: [], guardrails: [], knowledgeAreas: [], suggestedActions: [] };
    }

    return NextResponse.json({ ok: true, persona: data });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req) {
  const authError = await requireAuth(req);
  if (authError) return authError;

  try {
    const { topic, customInstructions } = await req.json();

    const raw = await generateText({
      system: PERSONA_SYSTEM,
      prompt: `Generate a Custom GPT configuration.
${topic ? `Focus area: ${topic}` : ''}
${customInstructions ? `Additional instructions: ${customInstructions}` : ''}`,
      json: true,
      temperature: 0.7,
      maxTokens: 4000,
    });

    let data;
    try {
      data = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw;
    } catch {
      data = { name: 'PCTechGuy', description: 'UK PC building expert', systemPrompt: raw };
    }

    // Save to file
    const outputFile = path.join(process.cwd(), 'public', 'gpt-persona.json');
    fs.mkdirSync(path.dirname(outputFile), { recursive: true });
    fs.writeFileSync(outputFile, JSON.stringify(data, null, 2), 'utf8');

    return NextResponse.json({ ok: true, persona: data, savedTo: outputFile });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
