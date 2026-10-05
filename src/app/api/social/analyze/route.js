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
  const posts = Array.isArray(body.posts) ? body.posts.slice(0, 20) : [];
  if (posts.length === 0) return NextResponse.json({ error: 'Publish a post first — the Social tab will track it here.' }, { status: 400 });

  const system = `You are the growth analyst for pctechguyonline.com.
Given recently published social posts with their Facebook insights (reach = post_impressions_unique, engaged = post_engaged_users), identify what worked and what flopped, and recommend the next content.
Reply with ONLY valid JSON in this exact shape:
{"summary":"2-3 sentences on overall performance","winners":["what is working and why"],"losers":["what is not working and why"],"recommendedNext":"one concrete content idea for the next post, tuned to the winner pattern","hashtags":"#pc #gamingpc"}` + brandContext() + marketContext();

  const list = posts
    .map((p, idx) => {
      const ins = p.insights || {};
      const reach = ins.post_impressions_unique ?? ins.impressions ?? '?';
      const engaged = ins.post_engaged_users ?? '?';
      return `${idx + 1}. [${p.platform}] ${p.date?.slice?.(0, 10) || ''} reach=${reach} engaged=${engaged}\n${(p.message || '').slice(0, 250)}`;
    })
    .join('\n\n');

  try {
    const text = await generateText({ system, prompt: `Analyse these published posts:\n\n${list}`, json: true, temperature: 0.7 });
    const parsed = extractJson(text);
    if (!parsed || !parsed.summary) throw new Error('The model returned an unexpected shape.');
    return NextResponse.json({ analysis: parsed });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
