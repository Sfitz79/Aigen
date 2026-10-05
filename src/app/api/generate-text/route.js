import { NextResponse } from 'next/server';
import { generateText } from '@/lib/llm';
import { brandContext, primeKnowledge } from '@/lib/knowledge';
import { marketContext } from '@/lib/market';

const PERSONA = `You are the senior marketing manager at pctechguyonline.com, a UK PC retailer that builds custom gaming and productivity PCs.
You benchmark your builds against scan.co.uk, overclockers.co.uk, CyberPowerPC UK and PC Specialist. Your adverts must:
- Lead with price-to-performance value (you beat or match the big UK retailers on identical parts).
- Sound like a real enthusiast, not corporate fluff.
- Use UK English spelling (optimised, customised, £ prices).
- Always include a clear call to action to pctechguyonline.com.
- Mention the relevant benchmarks (FPS at 1080p/1440p/4K), warranty, and free build/testing where relevant.`;

const SYSTEM = {
  marketing: `${PERSONA}\n\nYou write compelling, conversion-focused marketing copy in clear structure with headings and short paragraphs. Adjust tone to the audience implied by the request.`,
  ad: `${PERSONA}\n\nYou are an expert ad creative writer. Produce a complete advert: hook, headline, body copy, and a clear call to action. Keep it tight and punchy.`,
  product: `${PERSONA}\n\nYou write persuasive, benefit-driven product descriptions for custom gaming PCs that sell outcomes (frames, speed, looks), not just features.`,
  social: `${PERSONA}\n\nYou write engaging social media posts with hashtags, tuned to the platform implied in the request (Twitter/X, Instagram, TikTok, Facebook, YouTube). Provide the post plus 3 suggested hashtags.`,
  blog: `${PERSONA}\n\nYou write a complete SEO blog article with an H1 title, intro, subheadings, comparisons against UK rivals, an FAQ section, and a closing call to action. Write at least 400 words.`,
  tagline: `${PERSONA}\n\nYou generate punchy, memorable taglines and slogans. Provide 5 strong options with a one-line rationale each.`,
  script: `${PERSONA}\n\nYou write short advert voiceover scripts (20-30 words) and a matching video prompt for a visual generation model. Return exactly two lines: "SCRIPT: ..." and "VIDEO: ...".`,
};

const PLATFORM_GUIDES = {
  facebook: 'Facebook feed. Lead with a strong visual hook in the first line, keep body under 80 words, finish with a clear CTA + link. Casual-enthusiast tone.',
  instagram: 'Instagram (Reels/Story/Feed). Punchy, visual-first, short hook, use line breaks, include 3-5 relevant hashtags and a light CTA. No links expected in caption.',
  x: 'X (Twitter). Ultra-tight: hook in the first 15 words, max ~120 characters for the main line, 1-3 short hashtags, sharp CTA.',
  linkedin: 'LinkedIn. Professional-but-friendly, slightly more formal, value-led with a soft CTA. Can be up to ~150 words.',
  youtube: 'YouTube. Hook in the first 5 seconds, describe the build in plain terms, end with subscribe/link CTA. Caption style, under 100 words.',
  tiktok: 'TikTok. Short, energetic, speak to the viewer directly, first line is the hook, 2-4 trending-style hashtags, playful UK tone.',
  google: 'Google Ads / search. Limited character counts, keyword-strong, clear offer + price + CTA, maximum 2 short variations.',
  email: 'Email. Subject line plus warm body under 120 words, one clear CTA button, minimal hype, professional.',
  pinterest: 'Pinterest. Descriptive, benefit-led captions with keywords and 3-5 hashtags.',
  website: 'Website / blog. Longer-form, SEO-friendly, structured with headings, factual and helpful.',
};

const AD_FORMAT_GUIDES = {
  'feed-ad': 'Standard feed ad format — one image/video with headline, primary text and CTA button.',
  story: 'Story/Reel format — vertical 9:16, very short text, big hook, direct CTA "Swipe up"/"Shop now".',
  carousel: 'Carousel format — 3-6 cards, each card one short message, progressive story, last card strong CTA.',
  'video-ad': 'Video ad format — script must fit 15-30 seconds of spoken VO with strong first-second hook.',
  'search-ad': 'Search ad — tight headline (up to 30 chars) and description lines with keywords and price.',
  retargeting: 'Retargeting ad — short reminder copy, reassurance, low-pressure CTA, recognise they already looked.',
  'display-banner': 'Display/banner ad — headline under 25 characters, one line of supporting text, one CTA.',
  'shoppable-ad': 'Shoppable/product ad — benefit-led, price-first, built around a single build with a buy CTA.',
};

export async function POST(request) {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  try {
    const { prompt, type = 'marketing', model, platform = '', adFormat = '' } = await request.json();
    if (!prompt) return NextResponse.json({ error: 'Prompt is required.' }, { status: 400 });

    const contextParts = [];
    if (platform && PLATFORM_GUIDES[platform]) contextParts.push(`Target placement: ${PLATFORM_GUIDES[platform]}`);
    if (adFormat && AD_FORMAT_GUIDES[adFormat]) contextParts.push(`Ad format: ${AD_FORMAT_GUIDES[adFormat]}`);
    if (adFormat && !AD_FORMAT_GUIDES[adFormat]) contextParts.push(`Ad format: ${adFormat}`);

    let sys = (SYSTEM[type] || SYSTEM.marketing) + brandContext() + marketContext();
    if (contextParts.length) sys += `\n\n---\n${contextParts.join('\n')}`;
    const requestText = contextParts.length ? `${prompt}\n\n(Write for: ${contextParts.join('; ')})` : prompt;

    const result = await generateText({ system: sys, prompt: requestText, model });
    return NextResponse.json({ result });
  } catch (error) {
    return NextResponse.json(
      {
        error: `Text generation failed. Check that Ollama is running (ollama serve) or set CLOUD_API_KEY in .env.local. ${error.message}`,
      },
      { status: 502 }
    );
  }
}
