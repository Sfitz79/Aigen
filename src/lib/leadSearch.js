/**
 * leadSearch.js — keyword search + lead mining across every source we can
 * legally reach.
 *
 * This is the unified "search engine" for leads. It takes a keyword catalogue
 * (buying intent, budgets, part names, urgency, problem signals), runs it over
 * a set of SOURCES, scores every hit against buyer intent + PC relevance, then
 * puts the results through the SAME gates as every other lead source:
 *   1. isPcLead   — PC/parts/performance relevant only.
 *   2. isUkLead   — strict UK/Eire gate; no geographic signal = rejected.
 *   3. minScore   — keyword/intent score threshold.
 *
 * Sources (each wrapped so one failing source never kills the sweep):
 *   rss      — the user's configured lead feeds (deal boards, forums).
 *   reddit   — official OAuth API: /r/<sub>/search?q=...&restrict_sr=1.
 *   x        — official API v2 recent search (app-only bearer token read).
 *   facebook — group feed reads via the user's own token (/me/groups → feed).
 *              Group keyword "search" was killed by FB in 2018, so this mines
 *              the feeds of groups the account is in — the READ path that's
 *              still allowed and doesn't scrape hidden data.
 *   webhook  — OSS/SERPTide-style browser-based monitor tools post detected
 *              posts here (the compliant FB-Groups route). See /api/leads/webhook.
 *
 * Every matched item becomes a `candidate`; qualifying ones are auto-filed via
 * appendLead (CSV store) with the standard dedupe, so sweeps are idempotent.
 */

import { readJson, writeJson, fetchFeed, parseRss } from './content.js';
import { appendLead } from './leads.js';
import { isPcLead, isUkLead } from './pcIntent.js';
import { matchesJunkRule } from './junkRules.js';
import { getSocialToken } from './socialAuth.js';
import { fbMyGroups, fbGroupFeed } from './social.js';

const REDDIT_API = 'https://oauth.reddit.com';
const X_API = 'https://api.x.com';

/* ------------------------------------------------------------------ */
/* Keyword catalogue + scoring                                         */
/* ------------------------------------------------------------------ */

export const LEAD_KEYWORD_CATALOG = {
  buying: [
    'looking for a pc', 'looking for a computer', 'need a pc', 'need a computer',
    'want a pc', 'want a gaming pc', 'pc build', 'build me a pc', 'building a pc',
    'recommend a pc', 'pc recommendations', 'best pc', 'best gaming pc',
    'budget pc', 'budget build', 'custom pc', 'prebuilt pc', 'pc for gaming',
    'pc for editing', 'pc for streaming', 'first gaming pc', 'new gaming pc',
    'upgrade my pc', 'upgrade my computer', 'upgrade my rig', 'upgrade my old pc',
    'gaming computer', 'help me build', 'help me choose', 'help me pick',
    'put together a pc', 'which pc', 'what pc', 'good pc', 'decent pc',
    'first build', 'gaming rig', 'need help picking', 'gaming setup',
  ],
  budget: [
    'budget of', 'around £', 'under £', 'about £', 'price range', 'max budget',
    'budget is', 'under 500', 'under 600', 'under 700', 'under 800',
    'under 900', 'under 1000', 'under 1200', 'under 1500', '£500', '£600',
    '£700', '£800', '£900', '£1000', '£1200', '£1500', '£2000',
  ],
  parts: [
    'rtx', 'ryzen', 'intel', 'nvidia', 'gpu', 'graphics card', 'cpu',
    'processor', 'ram', 'ssd', '1440p', '4k', '165hz', '240hz', '4080', '4090',
    '5070', '5080', '5090', '7800x3d', '9800x3d', 'ddr5', 'fps', 'monitor',
    '4070', '4060',
  ],
  urgent: ['asap', 'urgent', 'this week', 'tomorrow', 'quickly', 'right now'],
  problem: [
    'pc not working', 'pc died', 'pc broken', 'computer broke', 'blue screen',
    'overheating', 'no display', "won't turn on", 'wont turn on', "won't boot",
    'wont boot', 'fix my pc', 'pc repair', 'running slow', 'slow pc', 'low fps',
    'fps drops', 'stuttering', 'lagging', 'crashing', 'dead pc',
  ],
  optimizer: [
    'slow pc', 'running slow', 'slow computer', 'speed up', 'fps boost',
    'boost fps', 'clean my pc', 'clean up my pc', 'slow startup', 'boot time',
    'bloatware', 'freezing', 'freezes', 'sluggish', 'performance problem',
    'performance issues', 'optimize', 'optimisation', 'optimization',
    'fps drops', 'stutter', 'pc health check', 'high cpu', 'high ram usage',
    'crashes on games',
  ],
  service: [
    'pc repair', 'repair shop', 'fix my pc', 'repair my pc', 'pc broken',
    'computer broke', 'won\'t boot', 'wont boot', 'won\'t turn on',
    'wont turn on', 'blue screen', 'overheating', 'overheat', 'thermal paste',
    'no display', 'no signal', 'virus', 'malware', 'data recovery',
    'reinstall windows', 'pc cleaning', 'pc setup', 'new build won\'t post',
    'bios update', 'fans not spinning', 'pc dead', 'power supply clicking',
    'graphics card dying', 'monitor no signal',
  ],
  business: [
    'office pc', 'office computer', 'workstation', 'business pc',
    'business computer', 'trading pc', 'stock trading pc', 'render pc',
    'render workstation', 'video editing pc', '3d modelling pc', 'work pc',
    'pc for work', 'small business', 'company computers', 'office setup',
    'home office', 'work from home', 'new business pcs', 'replace our computers',
    'quote for computers',
  ],
  crimson: [
    'it provider', 'it support', 'it services', 'managed services',
    'managed service provider', 'manage computers', 'manage pcs', 'fleet of',
    'endpoints', 'endpoint management', 'remote management', 'remote support',
    'remote monitoring', 'deploy', 'deployment', 'rmm', 'patch management',
    'mdm', 'windows deployment', 'imaged pcs', 'rolling out computers',
    'new pcs for staff', 'staff computers', 'employee computers',
    'device management', 'smb', 'ticketing', 'cybersecurity for business',
  ],
  question: [
    'is it good', 'worth it', 'good for', 'can it run', 'does it run',
    'how many fps', 'should i get', 'should i buy', 'what do you recommend',
    'good enough', 'any good',
  ],
};

const CATEGORY_WEIGHTS = {
  buying: 25,
  budget: 20,
  parts: 22,
  urgent: 20,
  problem: 17,
  optimizer: 17,
  service: 17,
  business: 20,
  crimson: 22,
  question: 8,
  custom: 25,
};

/** The one buyer-intent regex used across RSS/Reddit/X/FB sweeps. */
export const BUYER_INTENT = /(looking for|want(?:ing)? to (buy|build|get|upgrade)|need(?: a| help| one)?|help me (choose|pick|build|get)|recommend\w* (a|for)|best (gaming )?pc|build me|put together|upgrade (my|my old|an)|buying (my|a|an)|first (gaming )?pc|new (gaming )?pc|budget (pc|build)|price range|under \u00a3|under \$|thinking of|considering|my old pc|current pc|rig for|pc for (gaming|editing|streaming|work)|cheap(?:est)? (gaming )?pc|worth it|good deal|pcs? deals|offer|discount)/i;

function normalise(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9£$€\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readConfig() {
  const raw = readJson('lead-search.json', null);
  if (raw && raw.keywords) return raw;
  return DEFAULT_CONFIG_SAFE();
}

/** Used when the config file hasn't been written yet. */
function DEFAULT_CONFIG_SAFE() {
  return {
    version: 2,
    minScore: 45,
    autoFile: true,
    keywords: LEAD_KEYWORD_CATALOG,
    sources: {
      rss: { enabled: true, minHits: 1, requireTitlePc: true },
      reddit: { enabled: true, subreddits: ['buildapc', 'buildapcforme', 'buildapcsalesuk', 'GamingPCBuildHelp', 'PC_Builders', 'pcmasterrace', 'techsupport', 'chelp', 'SystemTech', 'smallbusiness', 'msp', 'sysadmin'], limit: 25, timeWindow: 'week' },
      x: { enabled: false, maxResults: 10, queries: ['(gaming pc OR pc build) (uk OR london OR gbp OR pounds) -is:retweet lang:en'] },
      facebook: { enabled: true, groups: [], postLimit: 20 },
    },
    webhook: { minAiScore: 50 },
    lastRun: null,
  };
}

/**
 * Core keyword matcher. Returns the hits (keyword + category) and a 0-100
 * score. Weighted: a strong buying phrase is worth more than a budget mention,
 * which is worth more than a question mark. Multiple distinct categories stack
 * (capped) so "need a gaming pc under £800 for warzone asap" scores near the
 * top.
 */
export function matchKeywords(text, config) {
  const norm = ` ${normalise(text)} `;
  const cats = config?.keywords || LEAD_KEYWORD_CATALOG;
  const hits = [];
  const seen = new Set();
  for (const [category, words] of Object.entries(cats)) {
    for (const kw of Array.isArray(words) ? words : []) {
      const k = String(kw || '').toLowerCase().trim();
      if (!k || seen.has(k)) continue;
      // Word-boundary match so "ram" never matches inside "400gram" and "rtx"
      // never matches inside "gtx". \b is only forced at word-character edges,
      // so phrases like "under £8k" still hit on "under £".
      let re = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (/[a-z0-9]/.test(k[0])) re = `\\b${re}`;
      if (/[a-z0-9]/.test(k[k.length - 1])) re = `${re}\\b`;
      if (new RegExp(re, 'i').test(norm)) {
        hits.push({ keyword: k, category, weight: CATEGORY_WEIGHTS[category] || 10 });
        seen.add(k);
      }
    }
  }
  // Fallback intent match — catches phrasing that isn't in the catalogue.
  if (BUYER_INTENT.test(text)) {
    hits.push({ keyword: 'buyer-intent', category: 'intent', weight: 12 });
  }

  let points = 10;
  const catUsed = new Set();
  for (const h of hits) {
    if (!catUsed.has(h.category)) {
      catUsed.add(h.category);
      points += h.weight;
    } else {
      points += 1; // depth bonus for a second hit in the same category
    }
  }
  points += Math.min(10, hits.length * 2);             // multiple signal bonus
  if (String(text || '').trim().length >= 120) points += 8; // detailed post
  if (hits.some((h) => h.category === 'parts')) points += 3;
  const score = Math.min(100, points);

  return { score, hits, categories: [...catUsed] };
}

/**
 * Run the keyword algorithm over one item and decide whether it's a filed lead.
 * opts.dryRun = preview only — never writes to the CSV.
 * Returns { pass, reason, candidate } — candidate includes the scored lead.
 */
export function evaluateCandidate({ text = '', platform = '', source = '', url = '', leadName = '', groupId = '', groupName = '' }, config, { dryRun = false, feedKeywords = [], minHits } = {}) {
  const cleanText = String(text || '').slice(0, 300);
  const cfg = config || readConfig();

  // Owner-set junk rules (from Owner Portal → Junk) skip anything matching an
  // "ignore similar" rule before it is scored or filed.
  const junk = matchesJunkRule({ url, text: cleanText });
  if (junk) return { pass: false, reason: 'junk-rule', score: 0, hits: [], junk: junk.id };

  // Feed-level keywords (from lead-feeds.json) act like a 'custom' category.
  const merged = feedKeywords?.length
    ? { ...(cfg.keywords || LEAD_KEYWORD_CATALOG), custom: feedKeywords }
    : cfg.keywords;

  const { score, hits } = matchKeywords(cleanText, { keywords: merged });
  const minScore = Number(cfg.minScore ?? 45);
  if (score < minScore) return { pass: false, reason: 'below-score', score, hits };

  // minHits: explicit option > per-source config > 1 (default).
  const effectiveMinHits = Number(minHits ?? cfg.sources?.[platform]?.minHits ?? 1);
  if (hits.length < effectiveMinHits) return { pass: false, reason: 'too-few-hits', score, hits };

  const lead = { platform, source, leadName, url, groupId, groupName, messageSnippet: cleanText, status: 'new', score };
  if (!isPcLead(lead)) return { pass: false, reason: 'not-pc', score, hits, lead };
  const uk = isUkLead(lead);
  if (!uk.uk) return { pass: false, reason: 'not-uk', score, hits, lead, uk };

  const added = dryRun ? null : appendLead(lead);
  return {
    pass: true,
    reason: added?.ok === false ? (added.uk === false ? 'not-uk' : 'error') : 'matched',
    score,
    hits,
    uk,
    saved: added ? added.ok && added.added : null,
    dup: added ? added.ok && !added.added : null,
    lead,
  };
}

/* ------------------------------------------------------------------ */
/* Source connectors                                                   */
/* ------------------------------------------------------------------ */

async function runRssSource(config, opts) {
  const feeds = readJson('lead-feeds.json', []);
  if (!config.sources.rss?.enabled) return { source: 'rss', enabled: false, scanned: 0, candidates: [] };
  if (!Array.isArray(feeds) || feeds.length === 0) {
    return { source: 'rss', enabled: true, scanned: 0, candidates: [], note: 'No RSS lead feeds (Social > Leads).' };
  }

  // Reddit rate-limits aggressively (~1 request/~60s per IP for bursty clients),
  // so reddit.com feeds are fetched SEQUENTIALLY with pacing + one 429 retry.
  // Non-Reddit feeds keep the parallel path (they don't share this limiter).
  const redditFeeds = feeds.filter((f) => /reddit\.com/i.test(String(f.url || '')));
  const otherFeeds = feeds.filter((f) => !/reddit\.com/i.test(String(f.url || '')));

  const fetchOne = async (f) => {
    const tryFetch = async () => fetchFeed(f.url).then((xml) => parseRss(xml, f.name));
    try {
      return await tryFetch();
    } catch (e) {
      if (String(e?.message || '').includes('429')) {
        await new Promise((r) => setTimeout(r, 8000)); // brief backoff, then retry once
        try {
          return await tryFetch();
        } catch {
          return [];
        }
      }
      return [];
    }
  };

  const parsedByUrl = new Map();
  for (const f of redditFeeds) {
    parsedByUrl.set(f.url, await fetchOne(f));
    await new Promise((r) => setTimeout(r, 2500)); // pace reddit probes apart
  }
  const otherResults = await Promise.allSettled(otherFeeds.map(async (f) => ({ url: f.url, items: await fetchOne(f) })));
  for (const r of otherResults) {
    if (r.status === 'fulfilled') parsedByUrl.set(r.value.url, r.value.items);
  }

  const candidates = [];
  let scanned = 0;
  let titleRejected = 0;
  const requireTitlePc = config.sources.rss.requireTitlePc !== false;
  for (let i = 0; i < feeds.length; i++) {
    const feed = feeds[i];
    const items = parsedByUrl.get(feed.url) || [];
    for (const item of items) {
      scanned++;
      // Deal boards pad descriptions with non-PC product copy (ingredients lists,
      // TV specs, etc.), so for RSS feeds the *title* itself must be PC-relevant.
      if (requireTitlePc && item.title && typeof item.title === 'string' && !isPcLead({ messageSnippet: item.title })) {
        titleRejected++;
        continue;
      }
      const evalRes = evaluateCandidate({
        text: `${item.title} ${item.snippet}`,
        platform: 'rss',
        source: 'buyer-intent-search',
        url: item.link,
        groupId: '',
        groupName: feed.name,
      }, config, { ...opts, feedKeywords: feed.keywords });
      if (evalRes.pass) candidates.push({ ...evalRes, title: item.title, link: item.link, feedName: feed.name });
    }
  }
  return { source: 'rss', enabled: true, scanned, candidates, feeds: feeds.length, titleRejected };
}

async function redditToken() {
  const t = await getSocialToken('reddit');
  return t.token || '';
}

async function runRedditSource(config, opts) {
  const s = config.sources.reddit;
  if (!s?.enabled) return { source: 'reddit', enabled: false, scanned: 0, candidates: [] };
  const token = await redditToken();
  if (!token) return { source: 'reddit', enabled: true, scanned: 0, candidates: [], configured: false, note: 'Reddit not connected (Settings → Social).' };

  const subs = (s.subreddits || ['buildapc', 'buildapcforme']).map((x) => String(x).replace(/^r\//, '').trim()).filter(Boolean).slice(0, 10);
  const limit = Number(s.limit || 25);
  const time = s.timeWindow || 'week';

  const candidates = [];
  let scanned = 0;
  await Promise.allSettled(subs.map(async (sub) => {
    // One combined boolean query per subreddit keeps requests low and results fresh.
    const q = '(gaming pc OR pc build OR custom pc OR budget pc OR prebuilt pc OR upgrade my pc)';
    const url = `${REDDIT_API}/r/${sub}/search?restrict_sr=1&q=${encodeURIComponent(q)}&sort=new&t=${time}&limit=${limit}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'aigen-studio/1.0' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    for (const child of data?.data?.children || []) {
      const p = child?.data;
      if (!p) continue;
      scanned++;
      const evalRes = evaluateCandidate({
        text: `${p.title} ${p.selftext || ''}`,
        platform: 'reddit',
        source: 'keyword-search',
        url: `https://www.reddit.com${p.permalink || ''}`,
        leadName: p.author || '',
        groupId: `t3_${p.id || ''}`,
        groupName: `r/${sub}`,
      }, config, opts);
      if (evalRes.pass) candidates.push({ ...evalRes, title: p.title, link: `https://www.reddit.com${p.permalink || ''}` });
    }
  }));
  return { source: 'reddit', enabled: true, scanned, candidates, subreddits: subs.length };
}

async function runXSource(config, opts) {
  const s = config.sources.x;
  if (!s?.enabled) return { source: 'x', enabled: false, scanned: 0, candidates: [] };
  const token = (await getSocialToken('x')).token || '';
  if (!token) return { source: 'x', enabled: true, scanned: 0, candidates: [], configured: false, note: 'X read token not configured (X_API_TOKEN).' };

  const queries = (s.queries || []).slice(0, 3);
  const maxResults = Number(s.maxResults || 10);
  const candidates = [];
  let scanned = 0;

  await Promise.allSettled(queries.map(async (query) => {
    const url = `${X_API}/2/tweets/search/recent?query=${encodeURIComponent(query)}&max_results=${maxResults}&tweet.fields=author_id,created_at&user.fields=username,name&expansions=author_id`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    const users = new Map((data?.includes?.users || []).map((u) => [u.id, u.username || u.name || '']));
    for (const t of data?.data || []) {
      scanned++;
      const username = users.get(t.author_id) || '';
      const evalRes = evaluateCandidate({
        text: t.text || '',
        platform: 'x',
        source: 'keyword-search',
        url: username ? `https://x.com/${username}/status/${t.id}` : '',
        leadName: username,
        groupId: t.id || '',
        groupName: 'X (public)',
      }, config, opts);
      if (evalRes.pass) candidates.push({ ...evalRes, title: String(t.text || '').slice(0, 140), link: username ? `https://x.com/${username}/status/${t.id}` : '' });
    }
  }));
  return { source: 'x', enabled: true, scanned, candidates, queries: queries.length };
}

async function runFacebookSource(config, opts) {
  const s = config.sources.facebook;
  if (!s?.enabled) return { source: 'facebook', enabled: false, scanned: 0, candidates: [] };
  const social = await getSocialToken('facebook');
  const token = social.token || social.userToken || '';
  if (!token) return { source: 'facebook', enabled: true, scanned: 0, candidates: [], configured: false, note: 'Facebook not connected.' };

  let groups = Array.isArray(s.groups) ? s.groups : [];
  try {
    if (!groups.length) {
      const mine = await fbMyGroups(token, 300);
      groups = (Array.isArray(mine) ? mine : []).filter((g) => String(g.privacy) === 'OPEN' || String(g.privacy) === 'CLOSED').map((g) => ({ id: g.id, name: g.name }));
    } else {
      groups = groups.map((g) => (typeof g === 'string' ? { id: g, name: g } : g));
    }
  } catch (e) {
    return { source: 'facebook', enabled: true, scanned: 0, candidates: [], configured: true, error: String(e?.message || e).slice(0, 200), note: 'Facebook group feed unavailable (token scope or rate limit).' };
  }

  const postLimit = Number(s.postLimit || 20);
  const candidates = [];
  let scanned = 0;
  await Promise.allSettled(groups.slice(0, 15).map(async (g) => {
    let feed;
    try {
      feed = await fbGroupFeed(g.id, token, postLimit);
    } catch {
      return;
    }
    for (const p of feed || []) {
      if (!p?.message) continue;
      scanned++;
      const evalRes = evaluateCandidate({
        text: p.message,
        platform: 'facebook',
        source: 'group-feed-search',
        url: p.permalink_url || `https://www.facebook.com/groups/${g.id}/`,
        leadName: p.from?.name || '',
        groupId: g.id,
        groupName: g.name || g.id,
      }, config, opts);
      if (evalRes.pass) candidates.push({ ...evalRes, title: String(p.message || '').slice(0, 140), link: p.permalink_url || '' });
    }
  }));
  return { source: 'facebook', enabled: true, scanned, candidates, groups: groups.length };
}

/* ------------------------------------------------------------------ */
/* Orchestrator                                                        */
/* ------------------------------------------------------------------ */

/**
 * Run the keyword search across all enabled sources. Parallel + allSettled:
 * one source hitting a rate limit or a 500 never blocks the others.
 *
 * @returns {object} { candidates, filed, bySource, scanned, fresh, config }
 *   candidatesth has per-item details (score, hits, uk, saved/dup).
 */
export async function runKeywordSearch({ sources = ['rss', 'reddit', 'x', 'facebook'], dryRun = false, config: cfg = null } = {}) {
  const config = cfg || readConfig();
  const opts = { dryRun };

  const runners = {
    rss: runRssSource,
    reddit: runRedditSource,
    x: runXSource,
    facebook: runFacebookSource,
  };

  const results = await Promise.allSettled(
    sources.map((name) => runners[name] ? runners[name](config, opts) : Promise.resolve({ source: name, disabled: true }))
  );

  const bySource = {};
  let scanned = 0;
  let filed = 0;
  const all = [];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const name = sources[i];
    const out = r.status === 'fulfilled' ? r.value : { source: name, error: String(r.reason?.message || r.reason || 'failed').slice(0, 200), candidates: [], scanned: 0 };
    bySource[name] = { enabled: !out.disabled, scanned: out.scanned || 0, candidates: (out.candidates || []).length, configured: out.configured, note: out.note, error: out.error, titleRejected: out.titleRejected || 0 };
    scanned += Number(out.scanned || 0);
    for (const c of out.candidates || []) {
      all.push(c);
      if (c.saved) filed++;
    }
  }

  if (!dryRun) {
    writeJson('lead-search.json', { ...config, lastRun: { at: new Date().toISOString(), scanned, filed, bySource } });
  }

  return { candidates: all, filed, bySource, scanned, fresh: dryRun, config };
}

/** Webhook ingest for browser-based monitor tools (OSS/SERPTide/Devi-style). */
export async function ingestWebhookLead(body = {}) {
  const config = readConfig();
  const content = String(body.content || body.message || body.text || '').trim();
  if (!content) return { ok: false, error: 'No message content to evaluate.', ignored: true };

  const aiScore = Number(body.aiScore);
  const minAi = Number(config.webhook?.minAiScore ?? 50);
  if (Number.isFinite(aiScore) && aiScore < minAi) {
    return { ok: false, ignored: true, reason: 'low-ai-score', aiScore, minAi };
  }

  const evalRes = evaluateCandidate({
    text: content,
    platform: String(body.platform || 'social').slice(0, 20),
    source: 'webhook-monitor',
    url: String(body.postUrl || body.url || '').trim(),
    leadName: String(body.authorName || body.author || '').trim(),
    groupId: String(body.externalId || body.postId || '').trim(),
    groupName: String(body.groupName || body.platform || '').trim(),
  }, config);

  if (!evalRes.pass) return { ok: false, ignored: true, reason: evalRes.reason, score: evalRes.score };
  return { ok: true, reason: evalRes.reason, saved: evalRes.saved, dup: evalRes.dup, score: evalRes.score, hits: evalRes.hits, matchedKeywords: evalRes.hits?.map((h) => h.keyword) };
}

export default { runKeywordSearch, ingestWebhookLead, matchKeywords, evaluateCandidate, LEAD_KEYWORD_CATALOG, BUYER_INTENT };