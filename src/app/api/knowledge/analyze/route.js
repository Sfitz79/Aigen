import { NextResponse } from 'next/server';
import { generateText, extractJson } from '@/lib/llm';
import { readRaw, readBrief, writeBrief } from '@/lib/knowledge';

export const dynamic = 'force-dynamic';

export async function POST() {
  const all = readRaw();
  const MARKET_CHANNELS = new Set(['website', 'facebook', 'instagram', 'ad', 'history', 'video', 'product', 'project']);
  const entries = all.filter((e) => MARKET_CHANNELS.has(e.channel) && (e.text || '').trim().length >= 20);
  if (entries.length < 3) {
    return NextResponse.json({ error: `Only ${entries.length} marketing sample(s) stored — pull website / Facebook / Instagram first.` }, { status: 400 });
  }

  const system = `You are a brand strategist. Analyse a brand's past marketing samples and distil a reusable brand brief.
Reply with ONLY valid JSON in this exact shape:
{"voice":"2-3 sentences describing the brand's personality, language and rhythm",
"audience":"who they talk to and how they frame it",
"tones":["3-6 tones used or appropriate, e.g. 'enthusiast', 'helpful', 'no-nonsense'"],
"pillars":["4-6 recurring content themes/subjects"],
"formats":["3-5 post formats/styles that recur (question posts, build showcases, offers, testimonials...)"],
"cta":"how they typically end a post (call to action style, links, urgency)",
"doList":["5-8 style rules to keep"],
"dontList":["4-7 things to avoid (clichés, over-promising, tone mismatches)"]}`;

  const sample = entries
    .slice(-25)
    .map((e) => `[${e.channel}] ${e.text.slice(0, 1200)}`)
    .join('\n\n---\n\n');

  try {
    const text = await generateText({
      system,
      prompt: `Past marketing samples:\n\n${sample}`,
      json: true,
      temperature: 0.4,
    });
    const brief = extractJson(text);
    if (!brief || !brief.voice) throw new Error('The model returned an unexpected shape.');
    const prev = readBrief();
    const out = { ...brief, focus: brief.focus || prev?.focus || '', createdAt: new Date().toISOString(), sampleCount: entries.length };
    writeBrief(out);
    return NextResponse.json({ ok: true, brief: out });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
