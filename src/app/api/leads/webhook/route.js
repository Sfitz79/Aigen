import { NextResponse } from 'next/server';
import { ingestWebhookLead } from '@/lib/leadSearch';

export const dynamic = 'force-dynamic';

/**
 * POST /api/leads/webhook
 *
 * Ingest endpoint for browser-based lead-monitor tools (OneStopSocial,
 * SERPTide Leads, Devi AI, etc.). These tools read your logged-in feed and
 * POST detected posts here — no scraping of hidden data, no bypassing access
 * controls, fully compliant with Meta's Terms.
 *
 * Expected body (any reasonable casing):
 *   platform      "facebook" | "instagram" | ...
 *   groupName     group / feed name
 *   postId        external post id
 *   postUrl       permalink to the post
 *   authorName    poster handle / name
 *   author        alias for authorName
 *   content       post text          (also: message | text)
 *   matchedKeywords  []  keywords the tool detected
 *   aiScore       0-100 tool confidence (optional; below webhook.minAiScore is ignored)
 *
 * Every lead must pass the SAME gates as every other source before it's filed:
 * PC-relevant + UK/Eire-confirmable + score >= minScore.
 */
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ status: 'error', error: 'Expected a JSON body.' }, { status: 400 });
  }
  const res = await ingestWebhookLead(body);
  if (!res.ok) {
    return NextResponse.json({ status: 'ignored', reason: res.reason, score: res.score, matchedKeywords: res.matchedKeywords }, { status: 200 });
  }
  return NextResponse.json({
    status: 'stored',
    saved: res.saved,
    dup: res.dup,
    score: res.score,
    matchedKeywords: res.matchedKeywords || [],
  }, { status: 200 });
}

export function GET() {
  return NextResponse.json({ ok: true, name: 'Lead monitor webhook', method: 'POST', note: 'Send { platform, groupName, postId, postUrl, authorName, content, matchedKeywords, aiScore } with a JSON POST.' });
}