import { NextResponse } from 'next/server';
import { generateText, extractJson } from '@/lib/llm';
import { brandContext, primeKnowledge } from '@/lib/knowledge';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  const body = await request.json().catch(() => ({}));
  const buildName = String(body.buildName || 'your new PC').trim();
  const customerName = String(body.customerName || '').trim();

  const system = `You are the customer-success person at pctechguyonline.com, a UK custom PC builder.
Write three short, warm follow-up messages to a customer who just received their custom PC. All UK English, friendly and natural, no corporate tone.
Reply with ONLY valid JSON:
{"reviewRequest":"short message asking for a Trustpilot/Google review, low-pressure (max ~70 words)",
"photoAsk":"short message asking them to share a photo of their build for our gallery / a shout-out (max ~50 words)",
"checkIn":"short support check-in asking if everything is running well (max ~50 words)"}` + brandContext();

  try {
    const text = await generateText({ system, prompt: `Build: ${buildName}${customerName ? `\nCustomer: ${customerName}` : ''}`, json: true, temperature: 0.7 });
    const parsed = extractJson(text);
    if (!parsed || !parsed.reviewRequest) throw new Error('The model returned an unexpected shape.');
    return NextResponse.json(parsed);
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
