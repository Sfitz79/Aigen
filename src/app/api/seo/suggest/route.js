import { NextResponse } from 'next/server';
import { generateText, extractJson } from '@/lib/llm';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const audit = body.audit;
  const metrics = body.metrics || null;
  if (!audit?.url) return NextResponse.json({ error: 'Run a page audit first.' }, { status: 400 });

  const system = `You are an SEO editor for pctechguyonline.com, a gaming PC builder.
Given an on-page audit and optional Search Console metrics, give concrete edit suggestions.
Reply with ONLY valid JSON in this exact shape:
{"priority":"high|medium|low","issues":["rephrase the detected issues plainly"],"titleSuggestion":"improved title (under 65 chars)","metaSuggestion":"improved meta description (140-160 chars)","contentSuggestion":"2-3 lines of what to add or change in the body, specific to this page","h1Suggestion":"improved H1 if needed, else blank"}`;

  const metricsText = metrics
    ? `\nSearch metrics: ${metrics.clicks} clicks, ${metrics.impressions} impressions, CTR ${(metrics.ctr * 100).toFixed(1)}%, average position ${metrics.position}.`
    : '';

  try {
    const text = await generateText({
      system,
      prompt: `Audit for ${audit.url}:${metricsText}\nTitle: ${audit.title || '(missing)'}\nMeta: ${audit.metaDesc || '(missing)'}\nH1: ${(audit.h1s || []).join(' | ') || '(missing)'}\nWord count: ${audit.wordCount}\nDetected issues: ${(audit.issues || []).join('; ') || 'none'}\n\nPage text preview:\n${(audit.textPreview || '').slice(0, 2500)}`,
      json: true,
      temperature: 0.6,
    });
    const parsed = extractJson(text);
    if (!parsed) throw new Error('The model returned an unexpected shape.');
    return NextResponse.json({ suggestion: parsed });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
