import { NextResponse } from 'next/server';
import { generateText, extractJson } from '@/lib/llm';
import { brandContext, primeKnowledge } from '@/lib/knowledge';
import { marketContext } from '@/lib/market';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  const body = await request.json().catch(() => ({}));
  const lead = body.lead || {};
  const text = String(lead.messageSnippet || '').slice(0, 800);
  if (!text && !lead.leadName) return NextResponse.json({ error: 'A lead message (or name) is required.' }, { status: 400 });

  const system = `You are a friendly UK custom-PC builder (pctechguyonline.com) replying to a sales lead.
Write a short, natural outreach message that references something specific the person said.
Rules: UK English; 3-5 sentences max; sound human and genuinely helpful, not salesy; a light call to action (free quote / quick question) but no hard pressure; do not pretend you already have all details.
Reply with ONLY valid JSON: {"message":"the outreach message"}` + brandContext() + marketContext();

  try {
    const out = await generateText({
      system,
      prompt: `Lead from: ${lead.leadName ? `"${lead.leadName}"` : '(unknown)'}${lead.groupName ? ` in "${lead.groupName}"` : ''}
Their post: ${text}`,
      json: true,
      temperature: 0.6,
    });
    const parsed = extractJson(out);
    return NextResponse.json({ message: parsed?.message || '' });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
