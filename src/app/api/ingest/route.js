import { NextResponse } from 'next/server';
import { ingestWebhookLead } from '@/lib/leadSearch';

export const dynamic = 'force-dynamic';

/**
 * POST /api/ingest
 *
 * Universal ingestion endpoint for platform bots (TikTok, Reddit, YouTube,
 * Twitter/X, FB/IG/Threads browser bots). All bots send the same shape and
 * AiGen runs the same quality gates (PC-relevant, strict UK/Eire, minScore)
 * before anything is filed.
 *
 * Expected body:
 *   platform         tiktok | reddit | youtube | twitter | facebook | instagram | threads
 *   externalId       source post/comment id       (also: postId)
 *   authorName       poster handle / name         (also: author)
 *   content          post/comment text            (also: message | text)
 *   postUrl          permalink to the post        (also: url)
 *   matchedKeywords  [] keywords detected         (optional, used for scoring)
 *   groupName        subreddit / page / feed name (optional)
 *   aiScore          0-100 tool confidence        (optional; < webhook.minAiScore ignored)
 *
 * Fully compliant: this is the route browser-monitor tools POST to — it never
 * scrapes hidden data or bypasses access controls.
 */
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ status: 'error', error: 'Expected a JSON body.' }, { status: 400 });
  }

  const res = await ingestWebhookLead(body);
  if (!res.ok) {
    return NextResponse.json({
      status: 'ignored',
      reason: res.reason,
      aiScore: res.aiScore,
      score: res.score,
      matchedKeywords: res.matchedKeywords,
    }, { status: 200 });
  }

  return NextResponse.json({
    status: 'stored',
    lead: {
      platform: body.platform,
      externalId: body.externalId || body.postId,
      authorName: body.authorName || body.author,
      content: body.content || body.message || body.text,
      postUrl: body.postUrl || body.url,
      groupName: body.groupName,
      matchedKeywords: res.matchedKeywords || body.matchedKeywords || [],
    },
    saved: res.saved,
    dup: res.dup,
    score: res.score,
  }, { status: 200 });
}

export function GET() {
  return NextResponse.json({
    ok: true,
    name: 'AiGen universal ingestion endpoint',
    method: 'POST',
    note: 'Send { platform, externalId, authorName, content, postUrl, matchedKeywords, groupName }. All bots POST here.',
  });
}