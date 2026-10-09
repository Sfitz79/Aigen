import { generateText } from './llm.js';

const PLATFORM_LIMITS = {
  tiktok: { titleMax: 150, captionMax: 2200, hashtagsMax: 5, hashtagStyle: 'trending' },
  youtube: { titleMax: 100, captionMax: 5000, hashtagsMax: 15, hashtagStyle: 'searchable' },
  instagram: { titleMax: 0, captionMax: 2200, hashtagsMax: 30, hashtagStyle: 'mixed' },
  facebook: { titleMax: 0, captionMax: 63206, hashtagsMax: 3, hashtagStyle: 'minimal' },
  x: { titleMax: 0, captionMax: 280, hashtagsMax: 3, hashtagStyle: 'punchy' },
  linkedin: { titleMax: 0, captionMax: 3000, hashtagsMax: 5, hashtagStyle: 'professional' },
  reddit: { titleMax: 300, captionMax: 500, hashtagsMax: 0, hashtagStyle: 'none' },
};

const SYSTEM = `You are an expert social media content strategist for pctechguyonline.com, a UK custom PC retailer.
Generate platform-optimised social media metadata for a video post.

Return JSON with exactly these keys:
{
  "title": "Video title (used by YouTube, ignored by others)",
  "caption": "Platform-specific caption/post text, optimised for engagement",
  "hashtags": ["array", "of", "relevant", "hashtags"],
  "description": "Short SEO-friendly description for video metadata"
}

Rules:
- Use UK English spelling (optimised, customised, £,colour)
- Sound like a real enthusiast, not corporate fluff
- Match the platform's tone and character limits
- Lead with a hook in the first line
- Include a clear call to action
- For TikTok: energetic, direct, Gen-Z-friendly
- For YouTube: informative, keyword-rich, with subscribe CTA
- For Instagram: visual-first, lifestyle, with hashtags
- For Facebook: conversational, community-focused
- For X: ultra-concise, punchy, news-worthy
- For LinkedIn: professional, value-led, industry insights
- For Reddit: authentic, community-first, value-driven. Use title+body format. NO hashtags — use flair. NEVER salesy. Lead with knowledge, not product`;

export async function generateSocialMetadata(videoSubject, script, { platforms = ['tiktok', 'youtube', 'instagram'] } = {}) {
  const platformList = platforms.join(', ');
  const prompt = `Generate social media metadata for a video about: "${videoSubject}"

Video script/narration:
${script?.slice(0, 1000) || 'No script available'}

Target platforms: ${platformList}
${platforms.map((p) => `- ${p}: ${PLATFORM_LIMITS[p]?.captionMax || 2000} char caption limit`).join('\n')}

Return a JSON object with a "platforms" key containing one entry per platform, each with title, caption, hashtags, and description.`;

  const raw = await generateText({
    system: SYSTEM,
    prompt,
    json: true,
    temperature: 0.7,
    maxTokens: 4000,
  });

  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw;
  } catch {
    data = { platforms: {} };
  }

  const result = {};
  for (const platform of platforms) {
    const limits = PLATFORM_LIMITS[platform] || {};
    const platformData = data.platforms?.[platform] || data.platforms?.[platform.toLowerCase()] || {};
    result[platform] = {
      title: truncate(platformData.title || data.title || '', limits.titleMax || 100),
      caption: truncate(platformData.caption || data.caption || generateFallbackCaption(videoSubject, platform), limits.captionMax || 2000),
      hashtags: (platformData.hashtags || data.hashtags || generateFallbackHashtags(videoSubject, platform)).slice(0, limits.hashtagsMax || 5),
      description: platformData.description || data.description || '',
    };
  }

  return result;
}

function truncate(str, max) {
  if (!str || !max) return str || '';
  return str.length > max ? str.slice(0, max - 3) + '...' : str;
}

function generateFallbackCaption(subject, platform) {
  const hooks = [
    `Ever wondered about ${subject}?`,
    `${subject} - here's what you need to know`,
    `Let's talk about ${subject}`,
  ];
  const hook = hooks[Math.floor(Math.random() * hooks.length)];
  const cta = 'Check out pctechguyonline.com for more!';
  return `${hook}\n\n${cta}`;
}

function generateFallbackHashtags(subject, platform) {
  const base = subject.toLowerCase().split(/\s+/).filter((w) => w.length > 3).slice(0, 3);
  const extras = {
    tiktok: ['tech', 'pcgaming', 'custompc', 'uktech', 'gamingsetup'],
    youtube: ['techreview', 'pcbuilding', 'custompc', 'gamingpc', 'techuk'],
    instagram: ['techlife', 'pcbuild', 'customgamingpc', 'uktech', 'buildpc'],
    facebook: ['tech', 'pcgaming'],
    x: ['tech', 'pc'],
    linkedin: ['technology', 'retail', 'ecommerce'],
    reddit: [],
  };
  return [...base, ...(extras[platform] || []).slice(0, 4)].map((h) => h.startsWith('#') ? h : `#${h}`);
}

export function formatPostForPlatform(metadata, platform) {
  const m = metadata[platform] || metadata;
  if (platform === 'reddit') {
    const parts = [];
    if (m.body) parts.push(m.body);
    else if (m.caption) parts.push(m.caption);
    return parts.join('\n\n');
  }
  const parts = [];
  if (m.caption) parts.push(m.caption);
  if (m.hashtags?.length) parts.push(m.hashtags.map((h) => h.startsWith('#') ? h : `#${h}`).join(' '));
  return parts.join('\n\n');
}

export { PLATFORM_LIMITS };
