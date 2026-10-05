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
  const items = Array.isArray(body.items) ? body.items.slice(0, 10) : [];
  if (items.length === 0) return NextResponse.json({ error: 'Select at least one competitor post.' }, { status: 400 });

  const system = `You are a competitive intelligence analyst for pctechguyonline.com, a custom gaming PC builder.
Review competitor posts and spot what is working so we can react with our own angle.
Reply with ONLY valid JSON in this exact shape:
{"observations":["3-5 specific observations about angles, offers or formats they keep using"],
"why":["for each observation, one line on why it might be performing"],
"angle":"our differentiator we can lean into for a reaction",
"draft":"a ready-to-publish social post (max ~200 words) that reacts with our own angle, references the topic, and includes a light call-to-action",
"hashtags":"#pc #gamingpc"}` + brandContext() + marketContext();

  const list = items.map((i, idx) => `${idx + 1}. [${i.source || 'feed'}] ${i.title}\n${(i.snippet || '').slice(0, 250)}`).join('\n\n');

  try {
    const text = await generateText({ system, prompt: `Analyse these competitor posts:\n\n${list}`, json: true, temperature: 0.7 });
    const parsed = extractJson(text);
    if (!parsed || !Array.isArray(parsed.observations)) throw new Error('The model returned an unexpected shape.');
    return NextResponse.json({ analysis: parsed });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
