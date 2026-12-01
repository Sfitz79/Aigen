import { NextResponse } from 'next/server';
import { publishPost } from '@/lib/publisher';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const body = await request.json().catch(() => ({}));
  const { message, imageUrl = '', videoUrl = '', platforms = [], bossOverride = null, catalogueProduct = null, productTagMode = 'auto' } = body;
  if (!message || !message.trim()) return NextResponse.json({ error: 'Post content is required.' }, { status: 400 });
  if (!Array.isArray(platforms) || platforms.length === 0) {
    return NextResponse.json({ error: 'Choose at least one platform.' }, { status: 400 });
  }
  // This route is authenticated and only reachable by the Boss in the studio, so it
  // is a MANUAL lane. It may therefore pass a bossOverride through - required to be
  // explicitly acknowledged, and recorded against the post by publisher.js. It
  // applies to every platform, not just TikTok. The auto-pilot and schedule lanes
  // call publishPost directly and can never set this.
  const override = bossOverride && typeof bossOverride === 'object'
    ? { acknowledged: bossOverride.acknowledged === true, reason: String(bossOverride.reason || '') }
    : null;
  const results = await publishPost({ message, imageUrl, videoUrl, platforms, bossOverride: override, catalogueProduct, productTagMode });
  return NextResponse.json({ results, bossOverrideApplied: Boolean(override?.acknowledged) });
}
