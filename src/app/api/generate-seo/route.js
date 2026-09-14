import { NextResponse } from 'next/server';
import { generateText } from '@/lib/llm';

export const dynamic = 'force-dynamic';

const SEO_SYSTEM = `You are an SEO specialist for pctechguyonline.com, a UK custom PC retailer.
Given a PC build or product description, produce JSON with exactly these keys:
{
  "title": "SEO title tag under 60 characters",
  "meta_description": "Meta description under 155 characters",
  "slug": "url-slug",
  "headline": "H1 headline",
  "keywords": ["5-8 long-tail keywords"],
  "faq": [{"q": "question", "a": "answer"}],
  "schema": "A JSON-LD Product schema object for this build, as a compact JSON string"
}
Use UK English. Target Google and AI search (include a natural summary sentence ideal for AI answer boxes).`;

export async function POST(request) {
  try {
    const { prompt, model } = await request.json();
    if (!prompt) return NextResponse.json({ error: 'Prompt is required.' }, { status: 400 });

    const raw = await generateText({
      system: SEO_SYSTEM,
      prompt,
      model,
      json: true,
      temperature: 0.4,
    });
    let data;
    try {
      data = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw;
    } catch {
      data = { title: '', meta_description: raw.slice(0, 150), slug: '', headline: '', keywords: [], faq: [], schema: '' };
    }
    return NextResponse.json({ ...data, raw });
  } catch (error) {
    return NextResponse.json({ error: `SEO generation failed: ${error.message}` }, { status: 502 });
  }
}
