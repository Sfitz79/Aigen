import { NextResponse } from 'next/server';
import { readPrices } from '@/lib/suppliers';
import { generateText } from '@/lib/llm';

export const dynamic = 'force-dynamic';

const GENERIC_WORDS = new Set(['gaming', 'custom', 'pc', 'computer', 'desktop', 'the', 'with', 'for', 'and', 'edition', 'black', 'white', 'rgb', 'plus']);

function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function tokens(name) {
  return norm(name).split(' ').filter((t) => t.length > 1 && !GENERIC_WORDS.has(t));
}

function matchPrice(componentName, prices) {
  const compTokens = tokens(componentName);
  if (compTokens.length === 0) return null;
  let best = null;
  let bestScore = 0;
  for (const p of prices) {
    const pTokens = tokens(p.name);
    if (pTokens.length === 0) continue;
    const overlap = pTokens.filter((t) => compTokens.includes(t)).length;
    const score = overlap / Math.min(compTokens.length, pTokens.length);
    if (score > bestScore) { bestScore = score; best = p; }
  }
  if (best && bestScore >= 0.5) return best;
  return null;
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const selling = Number(body.price);
  const components = Array.isArray(body.components) ? body.components.filter((c) => c?.name) : [];
  if (!selling || selling <= 0) return NextResponse.json({ error: 'Enter the selling price (£).' }, { status: 400 });
  if (components.length === 0) return NextResponse.json({ error: 'Add at least one component (name + qty).' }, { status: 400 });

  const prices = readPrices();
  let cost = 0;
  const lines = [];
  const matched = [];
  const unmatched = [];

  for (const c of components) {
    const qty = Number(c.qty) || 1;
    let price = null;
    let from = '';
    if (c.cost) {
      price = Number(c.cost);
      from = 'entered manually';
    } else {
      const m = matchPrice(c.name, prices);
      if (m && m.price) { price = m.price; from = m.supplier || 'prices.json'; }
    }
    if (price != null) {
      cost += price * qty;
      lines.push(`${c.name} x${qty} — £${price.toFixed(0)} (${from})`);
      matched.push({ name: c.name, qty, price });
    } else {
      unmatched.push(c.name);
      lines.push(`${c.name} x${qty} — no price on file`);
    }
  }

  const margin = selling - cost;
  const marginPct = selling > 0 ? Math.round((margin / selling) * 1000) / 10 : 0;
  const flags = [];
  if (marginPct < 15) flags.push({ kind: 'low', text: 'Margin under 15% — thin. Raise price, swap a component, or don\u2019t promote this build hard.' });
  else if (marginPct > 45) flags.push({ kind: 'high', text: 'Margin over 45% — check your price is still competitive vs scan.co.uk / OCUK.' });
  if (unmatched.length) flags.push({ kind: 'warn', text: `Unpriced parts: ${unmatched.join(', ')} — add to suppliers/prices.json or enter costs manually.` });

  let quote = '';
  try {
    const text = await generateText({
      system: `You are a salesperson at pctechguyonline.com, a UK custom PC builder. Write a short, warm quote message (max ~90 words, UK English) for a custom build: what it includes, the price, free build & testing, 2-year warranty, and a clear next step. Reply with ONLY the message text.`,
      prompt: `Build components:\n${lines.join('\n')}\nSelling price: £${selling}\nEstimated margin: ${marginPct}%`,
      temperature: 0.6,
    });
    quote = String(text || '').trim().replace(/^"|"$/g, '');
  } catch {
    quote = `Hi! Here's the quote for your build:\n\n${lines.join('\n')}\n\nTotal: £${selling.toLocaleString()}\n\nEvery build is hand-built, stress-tested and comes with a 2-year warranty. Want me to reserve it or adjust anything?\n\n— Simon, PCTechGuy Online`;
  }

  return NextResponse.json({
    cost: Math.round(cost),
    selling,
    margin: Math.round(margin),
    marginPct,
    lines,
    matched,
    unmatched,
    flags,
    recommendation: marginPct >= 15 && marginPct <= 45 ? 'healthy' : marginPct < 15 ? 'avoid' : 'check',
    quote,
  });
}
