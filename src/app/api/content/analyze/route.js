import { NextResponse } from 'next/server';
import { generateText, extractJson } from '@/lib/llm';
import { brandContext, primeKnowledge } from '@/lib/knowledge';
import { marketContext } from '@/lib/market';
import { fetchCommunityFeed } from '@/lib/content';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  const body = await request.json().catch(() => ({}));
  const items = Array.isArray(body.items) ? body.items.slice(0, 8) : [];
  if (items.length === 0) return NextResponse.json({ error: 'Select at least one news item.' }, { status: 400 });

  const community = await fetchCommunityFeed().catch(() => []);

  const system = `You are the content strategist for pctechguyonline.com, a PC builder and gaming PC retailer.
Turn raw tech news into concise, publish-ready briefs. Reply with ONLY valid JSON in this exact shape:
{"items":[{"title":"original title","link":"original url","headline":"short punchy headline (under 80 chars)","summary":"1-2 sentences of what it means for PC buyers","hook":"one relatable opening line to grab attention","hashtags":"#pc #gamingpc"}]}` + brandContext() + marketContext();

  const list = items.map((i, idx) => `${idx + 1}. [${i.source || 'feed'}] ${i.title}\nURL: ${i.link}\nSnippet: ${(i.snippet || '').slice(0, 300)}`).join('\n\n');
  const communityText = community.length
    ? `\n\n=== PCPitstop community feed (additional community-generated context) ===\n${community.slice(0, 10).map((c) => `- ${c.title}: ${(c.snippet || '').slice(0, 200)}`).join('\n')}`
    : '';

  try {
    const text = await generateText({ system, prompt: `Create briefs for these stories:\n\n${list}${communityText}`, json: true, temperature: 0.7 });
    const parsed = extractJson(text);
    const briefs = Array.isArray(parsed?.items) ? parsed.items : [];
    if (briefs.length === 0) throw new Error('The model returned an unexpected shape.');
    return NextResponse.json({ items: briefs, communityCount: community.length });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
