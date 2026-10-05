import { NextResponse } from 'next/server';
import { generateText, extractJson } from '@/lib/llm';
import { readMarket, writeMarket } from '@/lib/market';
import { brandContext, primeKnowledge } from '@/lib/knowledge';

export const dynamic = 'force-dynamic';

export async function POST() {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  const m = readMarket();
  const items = (m.items || []).slice(0, 40);
  if (items.length === 0) {
    return NextResponse.json({ error: 'No market items yet — pull the market pulse first (Run pull).' }, { status: 400 });
  }

  const system = `You are a PC hardware market analyst for pctechguyonline.com, a UK custom gaming PC builder.
Summarise what is hot right now from deal boards and builder communities. Be specific, honest, and don't invent prices.
Reply with ONLY valid JSON in this exact shape:
{"topSellers":["3-5 products or categories people are actively buying/sharing, with why"],
"demand":["3-5 demand signals: what people are asking for, budget ranges, preferences"],
"stockNotes":["3-5 availability notes seen (restocks, shortages, pre-orders)"],
"trends":["3-5 trends worth referencing in marketing copy"],
"brief":"one short paragraph a content team can read in 20 seconds to stay current"}`;

  const list = items.map((i) => `[${i.source}] ${i.title}${i.price ? ` — £${i.price}` : ''}${i.stockNote ? ` (${i.stockNote})` : ''}`).join('\n');

  try {
    const text = await generateText({ system: system + brandContext(), prompt: `Market signals over the last few days:\n\n${list}`, json: true, temperature: 0.4 });
    const brief = extractJson(text);
    if (!brief || !brief.topSellers) throw new Error('The model returned an unexpected shape.');
    writeMarket({ ...m, brief: { ...brief, createdAt: new Date().toISOString() } });
    return NextResponse.json({ ok: true, brief });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
