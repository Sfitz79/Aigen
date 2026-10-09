import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { generateText, extractJson } from './llm.js';
import { CONFIG, getPrimaryDomain } from './config.js';

const INTEL_FILE = path.join(process.cwd(), 'public', 'content', 'web-intelligence.json');
const MAX_ITEMS = 30;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 aigen-studio/1.0';

export function defaultWebTopics() {
  return [
    'Gaming GPU market right now: RTX 50-series and RX 9000 availability, street prices, demand',
    'Best free ways to grow a local UK PC repair and custom PC business, from home with zero budget',
    'Facebook and Instagram organic reach best practice for small brands in 2026',
    'What UK buyers want from a custom gaming PC in 2026: specs, price points, demand signals',
    'Local SEO and Google reviews for a PC repair / custom PC shop: what actually ranks',
    'Zero-budget social media content ideas and formats for a custom gaming PC builder',
    'Email marketing for small ecommerce businesses without a marketing budget',
    'Competitor pricing and marketing tactics: scan.co.uk, overclockers.co.uk, CyberPowerPC UK, PC Specialist',
    'UK grants, funding schemes and free business support for sole traders starting or growing a micro business',
    'New free marketing tools, platforms and AI marketing tactics a zero-budget UK PC business should adopt',
  ];
}

export function configuredWebTopics() {
  const raw = String(CONFIG.webResearchTopics || '')
    .split(/[;\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return raw.length ? raw : defaultWebTopics();
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function defaultIntel() {
  return { updatedAt: new Date().toISOString(), items: [] };
}

export function readWebIntel() {
  try {
    const d = JSON.parse(fs.readFileSync(INTEL_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (d && Array.isArray(d.items)) return d;
  } catch {}
  return defaultIntel();
}

export function writeWebIntel(data) {
  fs.mkdirSync(path.dirname(INTEL_FILE), { recursive: true });
  fs.writeFileSync(INTEL_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function realUrl(href) {
  if (!href) return '';
  let u;
  try {
    u = new URL(href, 'https://example.com');
  } catch {
    return '';
  }
  if (u.hostname.includes('duckduckgo.com')) {
    const uddg = u.searchParams.get('uddg');
    if (!uddg) return '';
    try {
      return decodeURIComponent(uddg);
    } catch {
      return uddg;
    }
  }
  return u.href;
}

async function searchDuckDuckGo(query, max) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`DuckDuckGo HTTP ${res.status}`);
  const html = await res.text();
  const out = [];
  const blocks = html.split('<div class="result').slice(1);
  for (const b of blocks) {
    if (out.length >= max) break;
    const a = b.match(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/i);
    if (!a) continue;
    const target = realUrl(a[1]);
    if (!target || !/^https?:\/\//i.test(target)) continue;
    const title = stripHtml(a[2]);
    const s = b.match(/<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>(.*?)<\/a>/i);
    out.push({ title, url: target, snippet: s ? stripHtml(s[1]).slice(0, 300) : '', engine: 'duckduckgo' });
  }
  return out;
}

async function searchBingRss(query, max) {
  const url = `https://www.bing.com/search?format=rss&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Bing RSS HTTP ${res.status}`);
  const xml = await res.text();
  const out = [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const raw of items) {
    if (out.length >= max) break;
    const grab = (tag) => {
      const m = raw.match(new RegExp(`<${tag}(?:[^>]*)>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`, 'i'));
      return m ? stripHtml(m[1]) : '';
    };
    const link = grab('link');
    const title = grab('title') || link;
    if (!link || !/^https?:\/\//i.test(link) || !title) continue;
    out.push({ title, url: link, snippet: grab('description').slice(0, 300), engine: 'bing' });
  }
  return out;
}

export async function webSearch(query, { maxResults = 10 } = {}) {
  const errors = [];
  for (const fn of [searchDuckDuckGo, searchBingRss]) {
    try {
      const r = await fn(String(query || ''), Number(maxResults) || 10);
      if (r.length) return r;
    } catch (e) {
      errors.push(String(e?.message || e));
    }
  }
  throw new Error('Web search unavailable right now: ' + (errors.join(' | ') || 'no results returned.'));
}

async function fetchPageSnippet(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    if (!res.ok) return { ok: false, snippet: '', error: `HTTP ${res.status}` };
    const type = res.headers.get('content-type') || '';
    if (/application\/(pdf|octet-stream)|image\//i.test(type)) return { ok: false, snippet: '', error: 'binary' };
    let text = await res.text();
    if (type.includes('html') || text.includes('<html') || text.includes('<body')) text = stripHtml(text);
    text = text.replace(/\s+/g, ' ').trim().slice(0, 9000);
    if (text.length < 60) return { ok: false, snippet: '', error: 'no readable text' };
    return { ok: true, snippet: text };
  } catch (e) {
    return { ok: false, snippet: '', error: String(e?.message || e).slice(0, 100) };
  }
}

function distillSystem() {
  const primary = getPrimaryDomain();
  return `You are the research librarian for ${primary}, a UK CUSTOM GAMING PC builder run from home with a ZERO marketing budget. You read live web search results and page text and distil ONLY the genuinely useful, current facts into sharp marketing intelligence that improve the studio's knowledgebase and marketing skills.

Rules:
- Base everything ONLY on the search results and page content below. NEVER invent facts, prices, dates, figures or sources not present in them.
- Favour insights that are ACTIONABLE for a small UK PC business: market/GPU conditions, street prices, buyer demand, competitor moves, platform algorithm or content-format best practice, zero-budget tactics, pricing/margin or marketing skills that can be applied.
- UK English. Keep each insight to one or two sentences (max ~200 characters).
- Attach the exact source URL from the snippet that supports each insight. Never guess a URL.
- Set confidence "high" only when several sources agree or the source is authoritative; otherwise "medium". If an insight is an inference or projection, mark it explicitly inside the insight with "[projection]" or "[speculation]".
- Output ONLY a JSON object: {"learned":[{"insight":"...","source":"<https url>","confidence":"high|medium"}]} with up to 10 entries.
- If the snippets contain nothing useful for the business, return {"learned":[]} — never pad with generic filler.`;
}

export async function researchTopic({ topic, query, maxResults = 10, maxPages = 5, save = true } = {}) {
  const t = String(topic || '').trim();
  if (!t) throw new Error('A topic is required.');
  const q = String(query || `${t} UK`).trim();

  const results = await webSearch(q, { maxResults: Number(maxResults) || 10 });
  if (!results.length) throw new Error('No search results came back — the search engines may be blocking; try again shortly.');

  const read = await Promise.all(results.slice(0, Math.max(1, Number(maxPages) || 5)).map(async (r) => ({ ...r, ...(await fetchPageSnippet(r.url)) })));
  const usablePages = read.filter((r) => r.ok && r.snippet && r.snippet.length > 80).slice(0, 4);

  const searchBlock = results
    .slice(0, 10)
    .map((r, i) => `${i + 1}. ${r.title}\nURL: ${r.url}\nEngine snippet: ${(r.snippet || '').slice(0, 300) || '(none)'}`)
    .join('\n\n')
    .slice(0, 7000);
  const pagesBlock = usablePages
    .map((r) => `${r.title}\nURL: ${r.url}\nCONTENT: ${r.snippet.slice(0, 5200)}`)
    .join('\n\n')
    .slice(0, 18000);

  const prompt = `Topic being researched: ${t}\nSearch query used: ${q}\n\nSEARCH RESULTS:\n${searchBlock}\n\nPAGES READ (best-effort):\n${pagesBlock || '(no pages could be read — use only the search results above)'}\n\nDistil only what is real and useful. Output only the JSON.`;

  let learned = [];
  try {
    const raw = String(await generateText({ system: distillSystem(), prompt, json: true, temperature: 0.3, maxTokens: 2400 }));
    const parsed = extractJson(raw);
    if (parsed && Array.isArray(parsed.learned)) {
      learned = parsed.learned
        .map((l) => ({
          insight: String(l.insight || '').trim().slice(0, 240),
          source: String(l.source || '').trim(),
          confidence: String(l.confidence || 'medium'),
        }))
        .filter((l) => l.insight);
    }
  } catch (e) {
    throw new Error('Failed to distil research into knowledge: ' + String(e?.message || e).slice(0, 120));
  }

  const item = {
    id: 'wi-' + crypto.createHash('sha1').update(t.toLowerCase()).digest('hex').slice(0, 8),
    topic: t,
    query: q,
    researchedAt: new Date().toISOString(),
    learned,
    sources: results
      .slice(0, 8)
      .map((r) => ({ title: r.title, url: r.url, engine: r.engine })),
    note: 'Collected by the Genie from live web search — improves its knowledgebase and marketing skills.',
  };

  let saved = false;
  if (save) {
    const d = readWebIntel();
    const norm = t.toLowerCase();
    const existing = (d.items || []).find((i) => i.topic.toLowerCase() === norm);
    if (existing) {
      Object.assign(existing, item);
    } else {
      d.items.push(item);
    }
    d.items.sort((a, b) => new Date(b.researchedAt) - new Date(a.researchedAt));
    d.items = d.items.slice(0, MAX_ITEMS);
    d.updatedAt = new Date().toISOString();
    writeWebIntel(d);
    saved = true;
  }

  return {
    ok: true,
    topic: t,
    query: q,
    learned,
    sources: item.sources,
    saved,
    researchedAt: item.researchedAt,
    pagesRead: usablePages.length,
    text: `Researched "${t}" live from ${results.length} search results (${usablePages.length} pages read). ${learned.length} new insight(s) ${saved ? 'saved into my knowledgebase' : 'distilled'}:\n${learned.map((l, i) => `${i + 1}. ${l.insight}${l.source ? ` (${l.source})` : ''}`).join('\n')}`,
  };
}

export function webIntelContext() {
  const d = readWebIntel();
  const items = (d.items || []).slice(0, 10);
  if (!items.length) return '';
  const lines = items.map((it) => {
    const learns = (it.learned || []).slice(0, 6).map((l) => `- ${l.insight}${l.source ? ` (${l.source})` : ''}`);
    return `## ${it.topic} (researched ${new Date(it.researchedAt).toDateString()})\n${learns.join('\n')}`;
  });
  return `\n\n=== SELF-RESEARCHED MARKETING INTELLIGENCE (your own live web research, stored in your knowledgebase) ===
These current real-world facts were gathered by your own web_research runs and saved to web-intelligence.json so your advice and marketing skills keep improving. Reference them in strategy, copy and recommendations. Treat each as current as of its research date; never present a projection as a verified fact. To learn more, call web_research.
${lines.join('\n\n')}`;
}

export function webIntelStatus() {
  const d = readWebIntel();
  return { ok: true, topics: (d.items || []).length, updatedAt: d.updatedAt, items: (d.items || []).slice(0, 10).map((i) => ({ topic: i.topic, researchedAt: i.researchedAt, learned: (i.learned || []).length })) };
}