import { NextResponse } from 'next/server';
import { readSources, readCompetitorItems } from '@/lib/competitor';
import { readJson, writeJson } from '@/lib/content';
import { fbPageInfo } from '@/lib/social';
import { getSocialToken } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

const DAY = 24 * 60 * 60 * 1000;
const WINDOW = 30 * DAY;

function engagement(it) {
  return (Number(it.reactions) || 0) + (Number(it.comments) || 0) + (Number(it.shares) || 0);
}

export async function GET(request) {
  const url = new URL(request.url);
  let refresh = url.searchParams.get('refresh') === '1';
  const sources = readSources();
  const items = readCompetitorItems();

  const fbSources = sources.filter((s) => s.type === 'facebook');
  const fb = fbSources.length ? await getSocialToken('facebook') : null;
  const fbToken = fb?.userToken || fb?.token || '';
  const needsFbToken = fbSources.length > 0 && !fbToken;

  let pageInfos = readJson('competitor-pages.json', {});
  if (!refresh && Object.keys(pageInfos).length === 0) refresh = true;
  if (refresh && fbToken) {
    const updated = {};
    for (const s of fbSources) {
      try { updated[s.ref] = await fbPageInfo(s.ref, fbToken); } catch {}
    }
    if (Object.keys(updated).length) {
      pageInfos = { ...pageInfos, ...updated };
      writeJson('competitor-pages.json', pageInfos);
    }
  }

  const now = Date.now();
  const bySource = {};
  for (const it of items) {
    const key = it.source || 'unknown';
    (bySource[key] = bySource[key] || []).push(it);
  }

  const sourceStats = sources.map((s) => {
    const list = bySource[s.name] || [];
    const recent = list.filter((it) => it.pubDate && now - new Date(it.pubDate).getTime() <= WINDOW);
    const totalEng = recent.reduce((acc, it) => acc + engagement(it), 0);
    const withEng = list.filter((it) => engagement(it) > 0);
    const top = withEng.slice().sort((a, b) => engagement(b) - engagement(a))[0] || null;
    const last = list.slice().sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate))[0] || null;
    return {
      id: s.id,
      name: s.name,
      type: s.type,
      ref: s.ref,
      posts: list.length,
      posts30: recent.length,
      engagement30: totalEng,
      avgEngagement: recent.length ? Math.round(totalEng / recent.length) : 0,
      hasEngagementData: recent.some((it) => engagement(it) > 0),
      lastPost: last?.pubDate || null,
      topPost: top ? { title: top.title, link: top.link, reactions: top.reactions, comments: top.comments, shares: top.shares, engagement: engagement(top), pubDate: top.pubDate } : null,
      fans: pageInfos[s.ref]?.fan_count ?? null,
      pageName: pageInfos[s.ref]?.name || '',
      pageLink: pageInfos[s.ref]?.link || '',
    };
  });

  const totals = {
    competitors: sources.length,
    posts: items.length,
    posts30: sourceStats.reduce((a, s) => a + s.posts30, 0),
    engagement30: sourceStats.reduce((a, s) => a + s.engagement30, 0),
    avgPerPost: (() => {
      const p30 = sourceStats.reduce((a, s) => a + s.posts30, 0);
      const e30 = sourceStats.reduce((a, s) => a + s.engagement30, 0);
      return p30 ? Math.round(e30 / p30) : 0;
    })(),
  };
  const leader = sourceStats.slice().sort((a, b) => b.engagement30 - a.engagement30)[0] || null;

  return NextResponse.json({
    totals,
    leader,
    needsFbToken,
    sources: sourceStats,
    items: items.slice().sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate)).slice(0, 60),
  });
}
