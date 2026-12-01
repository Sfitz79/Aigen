import { NextResponse } from 'next/server';
import { readJson, writeJson } from '@/lib/content';
import { runKeywordSearch, LEAD_KEYWORD_CATALOG } from '@/lib/leadSearch';
import { getSocialToken } from '@/lib/socialAuth';
import { leadsSummary } from '@/lib/leads';
import { requireAuth } from '@/lib/apiUtils';
import { flushOutreach, primeOutreach, stageRedditPcReply } from '@/lib/outreach';

export const dynamic = 'force-dynamic';

function fillDefaults(json) {
  const cfg = json || {};
  const keywords = cfg.keywords && Object.keys(cfg.keywords).length
    ? cfg.keywords
    : LEAD_KEYWORD_CATALOG;
  const sources = cfg.sources || {};
  return {
    version: 3,
    minScore: Number(cfg.minScore ?? 45),
    autoFile: cfg.autoFile !== false,
    keywords,
    sources: {
      rss: { enabled: sources.rss?.enabled !== false, minHits: Math.max(1, Number(sources.rss?.minHits ?? 1)), requireTitlePc: sources.rss?.requireTitlePc !== false },
      reddit: {
        enabled: sources.reddit?.enabled === true, // default OFF (Boss 2026-10-27: Reddit monitored manually)
        subreddits: Array.isArray(sources.reddit?.subreddits) ? sources.reddit.subreddits : [],
        limit: Number(sources.reddit?.limit ?? 25),
        timeWindow: sources.reddit?.timeWindow || 'week',
        minHits: Math.max(1, Number(sources.reddit?.minHits ?? 1)),
      },
      x: {
        enabled: Boolean(sources.x?.enabled),
        maxResults: Number(sources.x?.maxResults ?? 10),
        queries: Array.isArray(sources.x?.queries) && sources.x.queries.length ? sources.x.queries : ['(gaming pc OR pc build) (uk OR london OR gbp OR pounds) -is:retweet lang:en'],
        minHits: Math.max(1, Number(sources.x?.minHits ?? 1)),
      },
      facebook: {
        enabled: sources.facebook?.enabled !== false,
        groups: Array.isArray(sources.facebook?.groups) ? sources.facebook.groups : [],
        postLimit: Number(sources.facebook?.postLimit ?? 20),
        minHits: Math.max(1, Number(sources.facebook?.minHits ?? 1)),
      },
    },
    webhook: { minAiScore: Number(cfg.webhook?.minAiScore ?? 50) },
    lastRun: cfg.lastRun || null,
  };
}

async function connectionStatus() {
  const [reddit, x, fb] = await Promise.all([
    getSocialToken('reddit').catch(() => ({ token: '' })),
    (async () => { const t = await getSocialToken('x').catch(() => ({ token: '' })); return { token: t.token || '' }; })(),
    getSocialToken('facebook').catch(() => ({ token: '', userToken: '' })),
  ]);
  return {
    reddit: Boolean(reddit.token),
    x: Boolean(x.token),
    facebook: Boolean(fb.token || fb.userToken),
    note: 'Facebook group feed mining needs a re-connected user token with user_groups scope.',
  };
}

export async function GET() {
  const cfg = fillDefaults(readJson('lead-search.json', null));
  return NextResponse.json({ config: cfg, catalog: LEAD_KEYWORD_CATALOG, status: await connectionStatus(), summary: leadsSummary() });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const cfg = fillDefaults(readJson('lead-search.json', null));
  if (body.redditThread) {
    const authError = await requireAuth(request);
    if (authError) return authError;
    await primeOutreach();
    const { ok, duplicate, error } = await stageRedditPcReply(body.redditThread);
    if (!ok) return NextResponse.json({ ok: false, error }, { status: 422 });
    const saved = await flushOutreach();
    if (!saved.ok) return NextResponse.json({ ok: false, error: 'The reply queue could not be saved.' }, { status: 503 });
    return NextResponse.json({ ok: true, duplicate: !!duplicate });
  }
  const requested = Array.isArray(body.sources) ? body.sources : ['rss', 'reddit', 'x', 'facebook'];
  const sources = requested.filter((s) => ['rss', 'reddit', 'x', 'facebook'].includes(s));
  const dryRun = body.dryRun === true;

  const res = await runKeywordSearch({ sources, dryRun, config: cfg });
  return NextResponse.json({
    ok: true,
    dryRun,
    scanned: res.scanned,
    filed: dryRun ? null : res.filed,
    bySource: res.bySource,
    matches: dryRun ? res.candidates.map((c) => ({ source: c.lead?.platform, title: c.title, link: c.link, score: c.score, hits: (c.hits || []).map((h) => h.keyword).slice(0, 8), reason: c.reason, snippet: c.lead?.messageSnippet })) : res.candidates.filter((c) => c.saved).map((c) => ({ source: c.lead?.platform, title: c.title, link: c.link, score: c.score })),
    summary: leadsSummary(),
  });
}

export async function PUT(request) {
  const body = await request.json().catch(() => ({}));
  const cfg = fillDefaults(readJson('lead-search.json', null));
  if (body.minScore !== undefined) {
    const n = Number(body.minScore);
    if (Number.isFinite(n) && n >= 0 && n <= 100) cfg.minScore = n;
  }
  if (body.autoFile !== undefined) cfg.autoFile = body.autoFile !== false;
  if (body.keywords && typeof body.keywords === 'object') {
    for (const [cat, words] of Object.entries(body.keywords)) {
      if (Array.isArray(words)) cfg.keywords[cat] = words.map((w) => String(w).trim()).filter(Boolean);
    }
  }
  if (body.subreddits && Array.isArray(body.subreddits)) cfg.sources.reddit.subreddits = body.subreddits.map((x) => String(x).replace(/^r\//, '').trim()).filter(Boolean);
  if (body.xQueries && Array.isArray(body.xQueries)) cfg.sources.x.queries = body.xQueries.map((x) => String(x).trim()).filter(Boolean);
  if (body.enabled && typeof body.enabled === 'object') {
    for (const [name, on] of Object.entries(body.enabled)) {
      if (cfg.sources[name]) cfg.sources[name].enabled = on !== false;
    }
  }
  if (body.minHits && typeof body.minHits === 'object') {
    for (const [name, n] of Object.entries(body.minHits)) {
      if (cfg.sources[name]) cfg.sources[name].minHits = Math.max(1, Number(n) || 1);
    }
  }
  for (const name of ['rss', 'reddit', 'x', 'facebook']) {
    if (body[`${name}MinHits`] !== undefined) cfg.sources[name].minHits = Math.max(1, Number(body[`${name}MinHits`]) || 1);
  }
  writeJson('lead-search.json', cfg);
  return NextResponse.json({ ok: true, config: cfg });
}
