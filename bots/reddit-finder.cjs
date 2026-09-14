/**
 * bots/reddit-finder.cjs
 *
 * Proven-reference bot: watches chosen subreddits for UK/Eire PC buying intent
 * and files every hit through AiGen's universal /api/ingest endpoint.
 *
 * Legal: uses Reddit's official public JSON endpoint — no scraping, no
 * bypassing, respects the same content anyone can view.
 *
 * Run:
 *   node bots/reddit-finder.cjs        (one pass)
 *   node bots/reddit-finder.cjs watch  (loop every 10 min)
 *
 * Config via env:
 *   AIGEN_BASE_URL   default http://localhost:3000
 *   REDDIT_SUBS      comma list, default buildapc,pcbuilds,pcbuildhelp,pcmasterraceuk
 *   SERP... (unused here)
 */
const sendToAiGen = require('./shared/sendToAiGen');

const SUBS = (process.env.REDDIT_SUBS || 'buildapc,pcbuilds,pcbuildhelp,pcmasterraceuk')
  .split(',').map((s) => s.trim()).filter(Boolean);

const KEYWORDS = [
  /\b(gaming|gaming pc|gaming desktop)\b/i,
  /\b(budget|cheap|affordable|under\s*\u00a3?)\b/i,
  /\b(build|building|upgrade|new pc|custom)\b/i,
  /\b(gpu|graphics card|rtx|4090|4080|4070|3060)\b/i,
  /\b(pre[- ]?built|tower|desktop)\b/i,
  /\b(uk|eire|ireland|england|scotland|wales|london|manchester)\b/i,
  /\u00a3\d{2,}/, // £NNN price signal
];

function isUkIntent(text) {
  const t = ` ${text} `;
  return (
    /\b(uk|ireland|ire|eire|england|scotland|wales|gbp|pounds|london|manchester|birmingham|leeds|glasgow|edinburgh)\b/i.test(t) ||
    /\u00a3\d{2,}/.test(t)
  );
}

async function scanSub(sub) {
  const url = `https://www.reddit.com/r/${encodeURIComponent(sub)}/new.json?limit=25`;
  const res = await fetch(url, { headers: { 'User-Agent': 'AiGen-LeadFinder/1.0 (pctechguyonline.com)' } });
  if (!res.ok) throw new Error(`r/${sub} HTTP ${res.status}`);
  const json = await res.json();
  const posts = json?.data?.children?.map((c) => c.data) || [];
  const hits = [];

  for (const post of posts) {
    const content = `${post.title || ''} ${post.selftext || ''}`.trim();
    const matchedKeywords = KEYWORDS.filter((re) => re.test(content)).map((re) => re.source);
    if (matchedKeywords.length >= 2 && isUkIntent(content)) {
      if (!sendToAiGen.unique(post.id)) continue;
      hits.push({
        platform: 'reddit',
        externalId: post.id,
        authorName: post.author,
        content,
        postUrl: `https://www.reddit.com${post.permalink || ''}`,
        matchedKeywords,
        groupName: `r/${sub}`,
      });
    }
  }
  return hits;
}

async function runWatch() {
  console.log(`[reddit-finder] watching: ${SUBS.join(', ')}`);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      for (const sub of SUBS) {
        const hits = await scanSub(sub);
        for (const h of hits) {
          const res = await sendToAiGen(h);
          console.log(`  [${res.status}] r/${sub} ${h.externalId} -> ${res.reason || res.status === 200 ? 'ok' : ''} (${h.matchedKeywords.join(', ')})`);
        }
      }
    } catch (err) {
      console.error('  scan error:', err.message);
    }
    await new Promise((r) => setTimeout(r, 10 * 60 * 1000));
  }
}

(async () => {
  const isWatch = process.argv[2] === 'watch';
  const runs = isWatch ? runWatch() : (async () => {
    for (const sub of SUBS) {
      try {
        const hits = await scanSub(sub);
        for (const h of hits) {
          const res = await sendToAiGen(h);
          console.log(`[reddit-finder] r/${sub} ${h.externalId} -> ${res.status} ${res.reason || ''} (${h.matchedKeywords.join(', ')})`);
        }
        console.log(`[reddit-finder] r/${sub}: ${hits.length} hit(s)`);
      } catch (err) {
        console.error(`[reddit-finder] r/${sub} error: ${err.message}`);
      }
    }
  })();
  await runs;
})().catch((e) => { console.error(e); process.exit(1); });