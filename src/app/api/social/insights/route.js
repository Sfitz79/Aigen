import { NextResponse } from 'next/server';
import { readPublished, writePublished } from '@/lib/publisher';
import { fbPostInsights } from '@/lib/social';
import { getSocialToken } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const refresh = url.searchParams.get('refresh') === '1';
    const posts = readPublished();
    const fb = await getSocialToken('facebook');

    if (refresh && fb.token) {
      // A published row with no `platform` (older/partial record) used to throw
      // here and 500 the whole route. Filter defensively instead.
      const fbPosts = posts.filter((p) => String(p?.platform || '').startsWith('facebook'));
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
  } catch (err) {
    // Never 500 the insights panel: it is a read-only status view and a failure
    // here must be visible in the UI, not as an opaque network error.
    return NextResponse.json(
      { posts: [], fbConfigured: false, error: String(err?.message || err).slice(0, 300) },
      { status: 200 }
    );
  }
}
