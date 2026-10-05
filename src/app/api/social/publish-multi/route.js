import { NextResponse } from 'next/server';
import { generateText } from '@/lib/llm';
import { publishPost } from '@/lib/publisher';
import { requireAuth } from '@/lib/apiUtils';
import { writeRuntimeJson } from '@/lib/runtimeStore';

export const dynamic = 'force-dynamic';

const ALL_PLATFORMS = ['tiktok', 'instagram', 'facebook', 'x', 'linkedin', 'reddit', 'youtube'];

function getPlatformRules(platform) {
  const rules = {
    tiktok: { maxCaption: 2200, maxHashtags: 5, tone: 'energetic, direct, Gen-Z-friendly, short punchy sentences' },
    instagram: { maxCaption: 2200, maxHashtags: 30, tone: 'visual-first, lifestyle, aspirational' },
    facebook: { maxCaption: 63206, maxHashtags: 3, tone: 'conversational, community-focused' },
    x: { maxCaption: 280, maxHashtags: 3, tone: 'ultra-concise, punchy, news-worthy' },
    linkedin: { maxCaption: 3000, maxHashtags: 5, tone: 'professional, value-led' },
    reddit: { maxCaption: 500, maxHashtags: 0, tone: 'authentic, community-first, value-driven, NEVER salesy' },
    youtube: { maxCaption: 5000, maxHashtags: 15, tone: 'informative, keyword-rich, with subscribe CTA' },
  };
  return rules[platform] || { maxCaption: 2000, maxHashtags: 5, tone: 'professional' };
}

const SYSTEM = `You are a social media content expert for pctechguyonline.com, a UK custom PC retailer.
Generate platform-optimised social media posts.

Rules:
- UK English throughout (optimised, customised, Â£)
- Sound like a real enthusiast, not corporate marketing
- Lead with value, not product placement
- Each platform has different norms â€” respect them
- Reddit: NO hashtags, use flair. NEVER salesy. Lead with knowledge, not product
- TikTok: energetic, hook in first line
- Instagram: visual-first, hashtag-heavy
- Facebook: conversational, community
- X: ultra-concise, punchy
- LinkedIn: professional, value-led
- YouTube: keyword-rich, informative`;

export async function POST(req) {
  const authError = await requireAuth(req);
  if (authError) return authError;

  try {
    const { topic, platforms = ['tiktok', 'instagram', 'x'], dryRun = false, customInstructions, bossOverride = null } = await req.json();

    // Manual lane (authenticated, Boss-initiated in the studio), so it may carry a
    // BOSS OVERRIDE of the quality gate - explicitly acknowledged, recorded by
    // publisher.js, and applied to every platform. The auto-pilot and schedule lanes
    // call publishPost directly and can never set it.
    const override = bossOverride && typeof bossOverride === 'object'
      ? { acknowledged: bossOverride.acknowledged === true, reason: String(bossOverride.reason || '') }
      : null;

    if (!topic) return NextResponse.json({ ok: false, error: 'topic is required' }, { status: 400 });

    const validPlatforms = platforms.filter((p) => ALL_PLATFORMS.includes(p));
    if (!validPlatforms.length) return NextResponse.json({ ok: false, error: 'No valid platforms specified' }, { status: 400 });

    const allResults = [];

    for (const platform of validPlatforms) {
      const rules = getPlatformRules(platform);

      const prompt = `Create a ${platform} post about: "${topic}"
${customInstructions ? `Additional instructions: ${customInstructions}` : ''}

Platform: ${platform}
Tone: ${rules.tone}
Max caption: ${rules.maxCaption} characters
Max hashtags: ${rules.maxHashtags} ${platform === 'reddit' ? '(use flair, not hashtags)' : ''}

Return JSON with exactly these keys:
{
  "title": "Post title (Reddit/YouTube only)",
  "caption": "The post content",
  "hashtags": ["array", "of", "hashtags"],
  "subreddit": "suggested subreddit (Reddit only)",
  "flair": "suggested flair (Reddit only)"
}`;

      try {
        const raw = await generateText({ system: SYSTEM, prompt, json: true, temperature: 0.7, maxTokens: 2000 });
        let content;
        try { content = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw; }
        catch { content = { caption: raw, hashtags: [] }; }

        // Enforce limits
        if (content.caption?.length > rules.maxCaption) content.caption = content.caption.slice(0, rules.maxCaption - 3) + '...';
        if (content.hashtags?.length > rules.maxHashtags) content.hashtags = content.hashtags.slice(0, rules.maxHashtags);

        if (dryRun) {
          allResults.push({ platform, ok: true, dryRun: true, content });
        } else {
          const caption = [content.caption, ...(content.hashtags || []).map((h) => h.startsWith('#') ? h : `#${h}`)].filter(Boolean).join('\n\n');
          const target = platform === 'reddit' ? { subreddit: content.subreddit || 'buildapc', title: content.title || caption.split('\n')[0].slice(0, 300), flair: content.flair } : {};
          const pubResults = await publishPost({ message: caption, platforms: [platform], bossOverride: override, ...target });
          allResults.push({ ...pubResults[0], content });
        }
      } catch (err) {
        allResults.push({ platform, ok: false, error: err.message });
      }
    }

    // Save the run record.
    //
    // This used to write into public/schedule/, which is READ-ONLY on Vercel, so
    // the write threw EROFS - and then the route answered
    // `{ ok: true, savedTo: <path> }`, telling the Boss a file existed when
    // nothing had been written. A `savedTo` that is not real is worse than no
    // field at all: it is an affirmative false statement about work completed.
    const record = { topic, platforms: validPlatforms, dryRun, results: allResults, savedAt: new Date().toISOString() };
    let savedTo = null;
    let saveError = null;
    try {
      const p = writeRuntimeJson(['public', 'schedule', `multi-publish-${Date.now()}.json`], record);
      savedTo = p;
    } catch (err) {
      // The PUBLISHES ALREADY HAPPENED. Reporting this as a failure would be a
      // lie in the other direction, so the results stand and the lost receipt is
      // reported honestly alongside them.
      saveError = String(err?.message || err).slice(0, 160);
      console.warn(`[publish-multi] published but could not save the run record: ${saveError}`);
    }

    return NextResponse.json({ ok: true, results: allResults, savedTo, ...(saveError ? { saveError } : {}) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
