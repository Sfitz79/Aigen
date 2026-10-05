import { NextResponse } from 'next/server';
import { generateText, extractJson } from '@/lib/llm';
import { brandContext, primeKnowledge } from '@/lib/knowledge';
import { marketContext } from '@/lib/market';

export const dynamic = 'force-dynamic';

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function POST(request) {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  const body = await request.json().catch(() => ({}));
  const prompt = String(body.prompt || '').trim();
  if (!prompt) return NextResponse.json({ error: 'Describe the campaign / build to land.' }, { status: 400 });

  const system = `You are the conversion copywriter for pctechguyonline.com, a UK custom gaming PC builder.
Create a focused landing page for an ad campaign. Reply with ONLY valid JSON in this exact shape:
{"headline":"one punchy H1 (under 12 words)","subheadline":"one supporting line","offer":"the core offer with price if relevant","bullets":["4-6 benefit bullets, UK English, outcome-led"],
"ctas":[{"label":"button text","url":"full url of where the button goes (use https://www.pctechguyonline.com/design-my-own-pc unless told otherwise)"}],
"trust":["3-4 trust lines: 2-year warranty, free build & testing, UK-built, reviews/benchmarks as relevant"],
"faq":[{"q":"question","a":"short answer"}],
"metaTitle":"SEO title under 60 chars","metaDescription":"meta description under 155 chars"}` + brandContext() + marketContext();

  try {
    const text = await generateText({ system, prompt: `Campaign: ${prompt}`, json: true, temperature: 0.6 });
    const d = extractJson(text);
    if (!d || !d.headline) throw new Error('The model returned an unexpected shape.');

    const bullets = (d.bullets || []).map(esc).map((b) => `<li>${b}</li>`).join('\n      ');
    const trust = (d.trust || []).map(esc).map((t) => `<span class="trust">✓ ${t}</span>`).join('\n      ');
    const faqs = (d.faq || [])
      .map((f) => `<details class="faq"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`)
      .join('\n      ');
    const ctas = (d.ctas || [])
      .map((c) => `<a class="cta" href="${esc(c.url)}" target="_blank">${esc(c.label)}</a>`)
      .join('\n      ');

    const html = `<section class="aigen-landing" style="all:revert; font-family:system-ui,sans-serif; max-width:720px; margin:0 auto; padding:40px 20px; color:#0f172a; line-height:1.5;">
  <p class="kicker" style="text-transform:uppercase; letter-spacing:.12em; font-size:12px; color:#6366f1; margin:0 0 8px;">PCTechGuy Online — UK Custom PCs</p>
  <h1 style="font-size:32px; line-height:1.15; margin:0 0 10px;">${esc(d.headline)}</h1>
  <p style="font-size:17px; color:#475569; margin:0 0 18px;">${esc(d.subheadline)}</p>
  <p style="font-size:18px; font-weight:600; color:#059669; margin:0 0 24px;">${esc(d.offer)}</p>
  <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:28px;">${ctas || '<a class="cta" href="https://www.pctechguyonline.com/design-my-own-pc" style="background:#4f46e5; color:#fff; padding:12px 22px; border-radius:10px; text-decoration:none; font-weight:600;">Design my build</a>'}</div>
  <ul style="margin:0 0 24px; padding-left:20px; color:#334155;">${bullets}</ul>
  <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:28px; font-size:13px; color:#166534;">${trust}</div>
  <h2 style="font-size:20px; margin:0 0 12px;">Quick answers</h2>
  <div style="display:grid; gap:10px; margin-bottom:28px;">${faqs}</div>
  <p style="font-size:12px; color:#94a3b8;">Hand-built in the UK · stress-tested before dispatch · 2-year warranty.</p>
</section>`;

    return NextResponse.json({ ...d, html, copied: true });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
