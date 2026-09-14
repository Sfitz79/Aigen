import { NextResponse } from 'next/server';
import { publishPost } from '@/lib/publisher';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const body = await request.json().catch(() => ({}));
  const { message, imageUrl = '', platforms = [] } = body;
  if (!message || !message.trim()) return NextResponse.json({ error: 'Post content is required.' }, { status: 400 });
  if (!Array.isArray(platforms) || platforms.length === 0) {
    return NextResponse.json({ error: 'Choose at least one platform.' }, { status: 400 });
  }
  const results = await publishPost({ message, imageUrl, platforms });
  return NextResponse.json({ results });
}
