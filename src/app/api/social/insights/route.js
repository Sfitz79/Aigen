import { NextResponse } from 'next/server';
import { readPublished, writePublished } from '@/lib/publisher';
import { fbPostInsights } from '@/lib/social';
import { getSocialToken } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const refresh = url.searchParams.get('refresh') === '1';
  const posts = readPublished();
  const fb = await getSocialToken('facebook');

  if (refresh && fb.token) {
    const fbPosts = posts.filter((p) => p.platform.startsWith('facebook'));
    for (const p of fbPosts) {
      try {
        p.insights = await fbPostInsights(p.id, fb.token);
        p.insightsError = '';
      } catch (err) {
        p.insightsError = err.message;
      }
    }
    writePublished(posts);
  }

  return NextResponse.json({ posts, fbConfigured: !!fb.token });
}
