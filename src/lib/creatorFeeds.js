import fs from 'node:fs';
import path from 'node:path';
import { fetchFeed, parseRss } from './content.js';
import { readRuntimeJson, writeRuntimeJson } from './runtimeStore.js';

const CREATOR_FILE = path.join(process.cwd(), 'public', 'content', 'creator-feed.json');

/**
 * UK tech creators whose YouTube content is safe to curate, credit and share
 * (fair dealing / commentary under UK copyright law). Each one's YouTube RSS
 * feed is always public and requires no API key.
 *
 * Credit line is included in every repost draft; we never re-use their images
 * or video clips — only a text summary + original link.
 */
export const CREATORS = [
  {
    id: 'linus',
    name: 'Linus Tech Tips',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCXuqSBlHAE6Xw-yeJA0Tunw',
    youtubeHandle: '@LinusTechTips',
    xHandle: '@LinusTech',
    site: 'https://www.lttlabs.com/',
    tags: ['gaming', 'hardware', 'reviews', 'gpu', 'cpu', 'laptops', 'tech news', 'rtx', 'ryzen', 'benchmark'],
  },
  {
    id: 'jayz',
    name: 'JayzTwoCents',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?user=Jayztwocents',
    youtubeHandle: '@JayzTwoCents',
    xHandle: '@JayzTwoCents',
    site: 'https://x.com/JayzTwoCents',
    tags: ['gaming', 'hardware', 'custom builds', 'watercooling', 'case review', 'gpu', 'cable management', 'thermals'],
  },
  {
    id: 'gamermeld',
    name: 'Gamer Meld',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCkK4Tzb9ieuAhcyWUZnLBBQ',
    youtubeHandle: '@gamermeld',
    xHandle: null,
    site: 'https://www.gamermeld.com/',
    tags: ['hardware', 'gpu', 'cpu', 'tech news', 'deals', 'nvidia', 'amd', 'intel'],
  },
  {
    id: 'hardwareunboxed',
    name: 'Hardware Unboxed',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCI8iQa1hv7oV_Z8D35vVuSg',
    youtubeHandle: '@HardwareUnboxed',
    xHandle: '@HardwareUnboxed',
    site: 'https://www.hardwareunboxed.com/',
    tags: ['hardware', 'gpu', 'cpu', 'benchmark', 'reviews', 'rtx', 'radeon', '1080p', '1440p', '4k', 'fps'],
  },
  {
    id: 'gamersnexus',
    name: 'Gamers Nexus',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UChIs72whgZI9w6d6FhwGGHA',
    youtubeHandle: '@GamersNexus',
    xHandle: '@GamersNexus',
    site: 'https://gamersnexus.net/',
    tags: ['hardware', 'gpu', 'cpu', 'reviews', 'thermals', 'benchmark', 'deep dive', 'psu', 'case', 'cooling'],
  },
];

/* ---------- storage ---------- */

export function readCreatorFeed() {
  return readRuntimeJson(['content', 'creator-feed.json'], { items: [], fetchedAt: null });
}

export function writeCreatorFeed(data) {
  // Must not write into the deployment bundle: on Vercel /var/task is read-only.
  return writeRuntimeJson(['content', 'creator-feed.json'], data);
}

/* ---------- fetch + filter ---------- */

/**
 * Fetch all creator feeds in parallel, filter to PC-relevant videos, dedupe
 * by link, and sort newest-first. Stores result to disk.
 * @returns {{ items: Array, fetchedAt: string, creators: string[], errors: string[] }}
 */
export async function fetchCreatorFeeds() {
  const fetchedAt = new Date().toISOString();
  const errors = [];
  const results = await Promise.allSettled(
    CREATORS.map(async (c) => {
      try {
        const xml = await fetchFeed(c.feedUrl, 25000);
        const rawItems = parseRss(xml, c.name);
        return rawItems.map((it) => ({
          ...it,
          creatorId: c.id,
          creatorName: c.name,
          creatorHandle: c.youtubeHandle,
          xHandle: c.xHandle,
          creatorSite: c.site,
          tags: c.tags,
        }));
      } catch (err) {
        errors.push(`${c.name}: ${err.message}`);
        return [];
      }
    })
  );

  let all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));

  // PC-relevance filter: keep anything whose title + snippet mentions a
  // PC / gaming / component keyword. Soft fail-open: if the creator's feed
  // is mostly PC content (all three are), we already mostly pass. The filter
  // just prunes non-PC filler (unboxing vlogs, Q&As, life updates).
  const PC_RE = /pc|gaming|game|build|gpu|cpu|processor|rtx|rx |ryzen|core i|motherboard|ram|ddr|ssd|nvme|monitor|keyboard|mouse|case|power supply|psu|cooling|watercool|benchmark|fps|screen|display|teardown|repair|upgrade|laptop|desktop|chip|nvidia|amd|intel|tech|hardware|review|unbox/i;
  all = all.filter((it) => PC_RE.test(`${it.title} ${it.snippet || ''}`));

  // Dedupe by link (same video in two creator feeds is unlikely but handle it)
  const seen = new Set();
  const items = [];
  for (const it of all) {
    if (it.link && !seen.has(it.link)) {
      seen.add(it.link);
      items.push(it);
    }
  }
  items.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

  const data = { items, fetchedAt, creators: CREATORS.map((c) => c.name), errors };
  writeCreatorFeed(data);
  return data;
}

/* ---------- credit-post drafting ---------- */

/**
 * Generate a credit + commentary post in brand voice for a creator item.
 * @param {{ title: string, link: string, creatorName: string, creatorHandle: string, snippet: string, creatorSite: string }} item
 * @param {{ angle?: string, tone?: string }} [opts]
 * @returns {string} ready-to-send social post text
 */
export function buildCreditPost(item, { angle = 'share' } = {}) {
  const angleHooks = {
    share: 'Great breakdown worth sharing',
    reaction: 'This got everyone talking',
    warning: 'Worth watching before you buy',
    news: 'Breaking tech news',
    insight: 'Key insight from the community',
    roundup: 'Our pick from this week\'s tech uploads',
  };
  const hook = angleHooks[angle] || angleHooks.share;
  const handle = item.creatorHandle || item.creatorName;

  // Extract first meaningful sentence from snippet for context
  const snippetClean = (item.snippet || '').replace(/["\n]+/g, ' ').trim();
  const contextSentence = snippetClean.split(/[.!?:]/)[0];
  const context = contextSentence.length > 40 ? contextSentence + '...' : '';

  // Brand-value line: ties the creator's topic back to what PCTechGuy actually
  // sells, so the post carries a genuine value proposition rather than being a
  // bare external link. Kept factual — never quotes prices/specs (the quality
  // gate rejects invented claims, and we don't hardcode ones that drift).
  const brandValue =
    'Watching while you plan your next build? We hand-build custom gaming PCs in the UK — specced around your budget, tested before it ships, 2-year warranty. Message us to spec yours.';

  const lines = [
    `${hook} — ${handle}'s latest take${context ? ':' : '.'}`,
    '',
    `"${item.title}"`,
    '',
    context,
    '',
    brandValue,
    '',
    `Watch the full video: ${item.link}`,
    '',
    `${item.creatorName}${item.xHandle ? ` (${item.xHandle})` : ''}${item.creatorSite ? ` — ${item.creatorSite}` : ''}`,
    '',
    `#PCTechGuyOnline #${(item.creatorName || '').replace(/\s+/g, '')} #PCGaming #TechCommunity #UKPCTech`,
  ];

  return lines.filter((l) => l !== undefined).join('\n');
}
