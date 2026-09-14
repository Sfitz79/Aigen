import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { readMarket } from '@/lib/market';
import { readCompetitorItems } from '@/lib/competitor';
import { generateText, extractJson } from '@/lib/llm';
import { brandContext } from '@/lib/knowledge';
import { marketContext } from '@/lib/market';

export const dynamic = 'force-dynamic';

const ALERTS_FILE = path.join(process.cwd(), 'public', 'analytics', 'alerts.json');

function readAlerts() {
  try {
    const d = JSON.parse(fs.readFileSync(ALERTS_FILE, 'utf8'));
    return Array.isArray(d) ? d : [];
  } catch {
    return [];
  }
}

function writeAlerts(list) {
  fs.mkdirSync(path.dirname(ALERTS_FILE), { recursive: true });
  fs.writeFileSync(ALERTS_FILE, JSON.stringify(list, null, 2), 'utf8');
}

const TRIGGERS = [
  { kind: 'launch', re: /(just (released|launched)|newly? (released|launched|arriv)|launch(es|ed|ing)?|release(s|d|ing)?|announced|unveiled|reveal(s|ed)?)/i, label: 'New hardware launch' },
  { kind: 'stock', re: /(back in stock|restock(ed|ing)?|in stock now|out of stock|shortage|limited stock|pre-?order)/i, label: 'Availability change' },
  { kind: 'price', re: /(price drop|price cut|save |deal |offer |discount|was \u00a3|\u00a3\d+ now)/i, label: 'Price / deal' },
];

function detect(title, snippet) {
  const text = `${title} ${snippet}`;
  for (const t of TRIGGERS) {
    if (t.re.test(text)) return { kind: t.kind, label: t.label };
  }
  return null;
}

function pcish(title, snippet) {
  return /(pc|gpu|graphics|rtx|rx|gtx|cpu|ryzen|core i|gaming|nvidia|amd|intel|console|oled|4k|144hz|monitor|ssd|ram|ddr5|case|motherboard)/i.test(`${title} ${snippet}`);
}

export async function GET() {
  const list = readAlerts().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return NextResponse.json({ alerts: list, open: list.filter((a) => a.status === 'new').length });
}

export async function PATCH(request) {
  const body = await request.json().catch(() => ({}));
  const list = readAlerts().map((a) => (a.id === body.id ? { ...a, status: body.status || a.status } : a));
  writeAlerts(list);
  return NextResponse.json({ alerts: list });
}

export async function POST() {
  const market = readMarket();
  const marketItems = market.items || [];
  const compItems = readCompetitorItems();
  const existing = readAlerts();
  const seen = new Set(existing.map((a) => a.url));

  const candidates = [];
  for (const it of marketItems) {
    const t = detect(it.title, it.snippet || it.title);
    if (t && pcish(it.title, it.snippet || it.title)) candidates.push({ ...it, kind: t.kind, label: t.label });
  }
  for (const it of compItems) {
    const t = detect(it.title, it.snippet);
    if (t) candidates.push({ ...it, kind: t.kind, label: t.label, competitor: true });
  }

  const fresh = [];
  for (const c of candidates) {
    const key = c.link || c.title;
    if (seen.has(key)) continue;
    seen.add(key);
    fresh.push(c);
  }

  let generated = 0;
  for (const c of fresh.slice(0, 5)) {
    try {
      const system = `You are the reactive social manager at pctechguyonline.com, a UK custom gaming PC builder.
Write a short, timely social post reacting to this ${c.kind} signal — on-brand, UK English, no hype, a light call-to-action. Max ~130 words.
Reply with ONLY JSON: {"post":"the post text","hashtags":"#pc #gamingpc"}` + brandContext() + marketContext();
      const text = await generateText({ system, prompt: `Signal (${c.label}): ${c.title}\n${(c.snippet || '').slice(0, 400)}`, json: true, temperature: 0.7 });
      const parsed = extractJson(text);
      const post = parsed?.post ? `${parsed.post}\n${parsed.hashtags || ''}` : '';
      const existingIdx = readAlerts().findIndex((a) => a.url === c.link);
      if (existingIdx >= 0) continue;
      const list = readAlerts();
      list.push({
        id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: c.kind,
        label: c.label,
        title: c.title,
        url: c.link || '',
        source: c.source || 'market',
        snippet: (c.snippet || '').slice(0, 300),
        post,
        status: 'new',
        createdAt: new Date().toISOString(),
      });
      writeAlerts(list);
      generated++;
    } catch {}
  }

  for (const c of fresh.slice(generated > 0 ? 5 : 5, 25)) {
    if (readAlerts().some((a) => a.url === c.link)) continue;
    const list = readAlerts();
    list.push({
      id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: c.kind,
      label: c.label,
      title: c.title,
      url: c.link || '',
      source: c.source || 'market',
      snippet: (c.snippet || '').slice(0, 300),
      post: '',
      status: 'new',
      createdAt: new Date().toISOString(),
    });
    writeAlerts(list);
  }

  const all = readAlerts().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return NextResponse.json({ ok: true, found: fresh.length, drafted: generated, alerts: all, open: all.filter((a) => a.status === 'new').length });
}
