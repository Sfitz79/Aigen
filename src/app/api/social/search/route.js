import { NextResponse } from 'next/server';
import { fbSearchGroups, fbMyGroups, fbGroupFeed, groupPostUrl } from '@/lib/social';
import { getSocialToken } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const groupId = (url.searchParams.get('groupId') || '').trim();
  const myGroups = ['1', 'true', 'yes'].includes((url.searchParams.get('myGroups') || '').toLowerCase());
  const limit = Number(url.searchParams.get('limit')) || 25;

  if (!q && !groupId && !myGroups) return NextResponse.json({ error: 'A search term, group ID, or myGroups=1 is required.' }, { status: 400 });
  if (limit < 1 || limit > 500) return NextResponse.json({ error: 'limit must be between 1 and 500.' }, { status: 400 });

  const t = await getSocialToken('facebook');
  const token = t.userToken || t.token;
  if (!token) return NextResponse.json({ error: 'Facebook is not connected. Go to Settings → Social (or the Facebook card at the top of this panel) and click Connect Facebook.', connect: true }, { status: 401 });

  try {
    if (groupId) {
      const posts = await fbGroupFeed(groupId, token, limit);
      return NextResponse.json({ posts: posts.map((p) => ({ ...p, permalink_url: groupPostUrl(groupId, p) })) });
    }
    if (myGroups) {
      const groups = await fbMyGroups(token, limit);
      return NextResponse.json({ groups });
    }
    const groups = await fbSearchGroups(q, token, limit);
    return NextResponse.json({ groups });
  } catch (err) {
    const msg = String(err?.message || err);
    const isGenericFbSearch = msg === 'An unknown error has occurred.';
    const error = isGenericFbSearch
      ? 'Facebook shut down open group search in 2018, so keyword search can\u2019t work (it returns "An unknown error has occurred."). This isn\u2019t a connection problem and reconnecting won\u2019t help. Use "My groups" instead \u2014 it lists every group you\u2019re a member of, and you can open any of them to scan posts for leads.'
      : msg;
    const connect = !isGenericFbSearch && /token|authorize|login|permission|grant/i.test(msg);
    return NextResponse.json({ error, connect }, { status: 502 });
  }
}
