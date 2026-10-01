import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config';
import { getSocialToken, socialAuthStatus } from './socialAuth';
import { readPublished } from './publisher';
import { fbPostInsights } from './social';
import { ga4Report, gscQuery, lastNDays } from './google';

const FB = 'https://graph.facebook.com/v23.0';
const LI_API = 'https://api.linkedin.com/v2';
const X_API = 'https://api.x.com';
const YT_API = 'https://www.googleapis.com/youtube/v3';
const TT_API = 'https://open.tiktokapis.com/v2';

const PLATFORM_META = {
  'facebook-page': { label: 'Facebook', color: '#1877f2', short: 'facebook' },
  'facebook-group': { label: 'Facebook Groups', color: '#1877f2', short: 'facebook' },
  instagram: { label: 'Instagram', color: '#e4405f', short: 'instagram' },
  x: { label: 'X', color: '#14171a', short: 'x' },
  linkedin: { label: 'LinkedIn', color: '#0a66c2', short: 'linkedin' },
  reddit: { label: 'Reddit', color: '#ff4500', short: 'reddit' },
  tiktok: { label: 'TikTok', color: '#69c9d0', short: 'tiktok' },
  youtube: { label: 'YouTube', color: '#ff0000', short: 'youtube' },
};

export function platformMeta(id) {
  return PLATFORM_META[id] || { label: id, color: '#6c60f3', short: id };
}

async function fbGraph(path, token) {
  const res = await fetch(`${FB}${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`, {
    signal: AbortSignal.timeout(20000),
  });
  return res.json().catch(() => ({}));
}

async function collectFacebook(days) {
  const fb = await getSocialToken('facebook');
  if (!fb.token || !fb.pageId) return { configured: false, platform: 'facebook' };

  const out = { configured: true, platform: 'facebook', label: 'Facebook', posts: [], page: null };
  const insRes = fetch(`${FB}/${fb.pageId}/insights?metric=page_views_total&period=day&limit=${days}&access_token=${encodeURIComponent(fb.token)}`);
  const metaRes = fetch(`${FB}/${fb.pageId}?fields=fan_count,followers_count,name,link&access_token=${encodeURIComponent(fb.token)}`);
  const [insJson, metaJson] = await Promise.all([insRes.then((r) => r.json()), metaRes.then((r) => r.json())]);

  if (!insJson.error) {
    const series = (insJson.data?.[0]?.values || []).map((v) => ({ date: String(v.end_time || '').slice(0, 10), views: v.value || 0 }));
    out.page = {
      name: metaJson.name || CONFIG.fbPageName || '',
      followers: metaJson.followers_count ?? metaJson.fan_count ?? null,
      link: metaJson.link || '',
      totalViews: series.reduce((a, s) => a + s.views, 0),
      series,
    };
  }

  const posts = readPublished().filter((p) => p.platform.startsWith('facebook')).slice(-30);
  for (const p of posts) {
    if (!p.insights) {
      try {
        p.insights = await fbPostInsights(p.id, fb.token);
        p.insightsError = '';
      } catch (err) {
        p.insightsError = err.message;
      }
    }
    out.posts.push({
      id: p.id,
      date: p.date,
      message: p.message,
      reach: p.insights?.post_impressions_unique ?? null,
      engaged: p.insights?.post_engaged_users ?? null,
    });
  }

  return out;
}

async function collectInstagram(days) {
  const ig = await getSocialToken('instagram');
  if (!ig.token || !ig.accountId) return { configured: false, platform: 'instagram' };
  const out = { configured: true, platform: 'instagram', label: 'Instagram', account: null };

  try {
    const acct = await fbGraph(`/${ig.accountId}?fields=id,username,followers_count,media_count,media.limit(25){id,caption,timestamp,like_count,comments_count,insights.metric(impressions,reach,likes,comments,shares,saved,views)}`, ig.token);
    if (!acct.error) {
      const latest = (acct.media?.data || []).slice(0, 25);
      out.account = {
        username: acct.username || '',
        followers: acct.followers_count ?? null,
        mediaCount: acct.media_count ?? null,
        totalReach: latest.reduce((a, m) => a + (m.insights?.data?.find((i) => i.name === 'reach')?.values?.[0]?.value || 0), 0),
        totalImpressions: latest.reduce((a, m) => a + (m.insights?.data?.find((i) => i.name === 'impressions')?.values?.[0]?.value || 0), 0),
        totalLikes: latest.reduce((a, m) => a + (m.like_count || 0), 0),
        totalComments: latest.reduce((a, m) => a + (m.comments_count || 0), 0),
      };
    }
  } catch {}

  return out;
}

async function collectX() {
  const x = await getSocialToken('x');
  if (!x.token) return { configured: false, platform: 'x' };
  const out = { configured: true, platform: 'x', label: 'X', account: null };

  try {
    const meRes = await fetch(`${X_API}/2/users/me?user.fields=public_metrics,username,name`, {
      headers: { Authorization: `Bearer ${x.token}` },
      signal: AbortSignal.timeout(20000),
    });
    const me = await meRes.json().catch(() => ({}));
    const u = me.data;
    if (u) {
      out.account = {
        username: u.username || '',
        name: u.name || '',
        followers: u.public_metrics?.followers_count ?? null,
        following: u.public_metrics?.following_count ?? null,
        tweets: u.public_metrics?.tweet_count ?? null,
      };
    }
  } catch {}

  return out;
}

async function collectYouTube() {
  const apiKey = CONFIG.youtubeApiKey;
  const channelId = CONFIG.youtubeChannelId;
  if (!apiKey || !channelId) return { configured: false, platform: 'youtube' };
  const out = { configured: true, platform: 'youtube', label: 'YouTube', channel: null };

  try {
    const res = await fetch(`${YT_API}/channels?part=statistics,snippet&id=${encodeURIComponent(channelId)}&key=${encodeURIComponent(apiKey)}`, {
      signal: AbortSignal.timeout(20000),
    });
    const d = await res.json().catch(() => ({}));
    const c = d.items?.[0];
    if (c) {
      out.channel = {
        title: c.snippet?.title || '',
        thumbnail: c.snippet?.thumbnails?.default?.url || '',
        subscribers: Number(c.statistics?.subscriberCount || 0),
        views: Number(c.statistics?.viewCount || 0),
        videos: Number(c.statistics?.videoCount || 0),
      };
    }
  } catch {}

  return out;
}

async function collectLinkedIn() {
  const li = await getSocialToken('linkedin');
  if (!li.token) return { configured: false, platform: 'linkedin' };
  const out = { configured: true, platform: 'linkedin', label: 'LinkedIn', profile: null };

  try {
    const res = await fetch(`${LI_API}/userinfo`, {
      headers: { Authorization: `Bearer ${li.token}` },
      signal: AbortSignal.timeout(20000),
    });
    const d = await res.json().catch(() => ({}));
    out.profile = { name: d.name || '', sub: d.sub || '', email: d.email || '' };
  } catch {}

  return out;
}

async function collectTikTok() {
  const tt = await getSocialToken('tiktok');
  if (!tt.token) return { configured: false, platform: 'tiktok' };
  const out = { configured: true, platform: 'tiktok', label: 'TikTok', account: null };

  try {
    const res = await fetch(`${TT_API}/user/info/?fields=open_id,union_id,display_name,follower_count,like_count,video_count`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tt.token}`, 'Content-Type': 'application/json; charset=UTF-8' },
      body: '{}',
      signal: AbortSignal.timeout(20000),
    });
    const d = await res.json().catch(() => ({}));
    const u = d.data?.user;
    if (u) {
      out.account = {
        displayName: u.display_name || '',
        followers: u.follower_count ?? null,
        likes: u.like_count ?? null,
        videos: u.video_count ?? null,
      };
    }
  } catch {}

  return out;
}

async function collectGa4Channels(days) {
  try {
    const period = lastNDays(days);
    const channels = await ga4Report({ dimensions: ['sessionDefaultChannelGroup'], metrics: ['screenPageViews', 'sessions'], ...period, rowLimit: 10 });
    const sources = await ga4Report({ dimensions: ['sessionSource', 'sessionMedium'], metrics: ['screenPageViews', 'sessions'], ...period, rowLimit: 20 });
    return {
      configured: Array.isArray(channels) && channels.length > 0,
      channels: channels.map((r) => ({ key: r.dims[0], views: r.metrics[0], sessions: r.metrics[1] })),
      sources: sources.map((r) => ({ key: `${r.dims[0]} / ${r.dims[1]}`, views: r.metrics[0], sessions: r.metrics[1] })),
    };
  } catch {
    return { configured: false, channels: [], sources: [] };
  }
}

async function collectGsc(days) {
  try {
    const period = lastNDays(days);
    const rows = await gscQuery({ dimensions: [], startDate: period.startDate, endDate: period.endDate, rowLimit: 1 });
    const totals = rows.reduce((a, r) => ({ clicks: a.clicks + (r.clicks || 0), impressions: a.impressions + (r.impressions || 0) }), { clicks: 0, impressions: 0 });
    return {
      configured: Array.isArray(rows),
      clicks: totals.clicks,
      impressions: totals.impressions,
    };
  } catch {
    return { configured: false, clicks: 0, impressions: 0 };
  }
}

function sourceRow({ id, label, visits = null, impressions = null, clicks = null }) {
  return { source: id, label, visits, impressions, clicks };
}

export async function collectAllSocialAnalytics(days = 30) {
  const [facebook, instagram, x, youtube, linkedin, tiktok, ga4, gsc] = await Promise.all([
    collectFacebook(days).catch((e) => ({ configured: false, platform: 'facebook', error: e.message })),
    collectInstagram(days).catch((e) => ({ configured: false, platform: 'instagram', error: e.message })),
    collectX().catch((e) => ({ configured: false, platform: 'x', error: e.message })),
    collectYouTube().catch((e) => ({ configured: false, platform: 'youtube', error: e.message })),
    collectLinkedIn().catch((e) => ({ configured: false, platform: 'linkedin', error: e.message })),
    collectTikTok().catch((e) => ({ configured: false, platform: 'tiktok', error: e.message })),
    collectGa4Channels(days),
    collectGsc(days),
  ]);

  const platforms = [facebook, instagram, x, youtube, linkedin, tiktok].filter((p) => p?.configured);

  const summary = {
    platforms,
    totalFollowers: platforms.reduce((a, p) => {
      const n = p.platform === 'facebook' ? p.page?.followers : p.platform === 'instagram' ? p.account?.followers : p.platform === 'x' ? p.account?.followers : p.platform === 'youtube' ? p.channel?.subscribers : p.platform === 'tiktok' ? p.account?.followers : null;
      return a + (Number(n) || 0);
    }, 0),
    totalViews: platforms.reduce((a, p) => {
      const n = p.platform === 'facebook' ? p.page?.totalViews : p.platform === 'youtube' ? p.channel?.views : null;
      return a + (Number(n) || 0);
    }, 0),
    ga4,
    gsc,
    sources: buildSources({ facebook, instagram, x, youtube, tiktok, ga4, gsc }),
  };

  return { days, fetchedAt: new Date().toISOString(), summary };
}

function buildSources({ facebook, instagram, x, youtube, tiktok, ga4, gsc }) {
  const rows = [];

  if (gsc?.configured) {
    rows.push(sourceRow({ id: 'google', label: 'Google Search', visits: gsc.clicks, impressions: gsc.impressions, clicks: gsc.clicks }));
  }

  if (ga4?.configured) {
    const totals = (ga4.channels || []).reduce((a, c) => ({ visits: a.visits + c.sessions, impressions: a.impressions + c.views }), { visits: 0, impressions: 0 });
    if (totals.impressions || totals.visits) {
      rows.push(sourceRow({ id: 'website', label: 'Website', visits: totals.visits, impressions: totals.impressions, clicks: null }));
    }
  }

  if (facebook?.configured) {
    const reach = (facebook.posts || []).reduce((a, pp) => a + (pp.reach || 0), 0);
    const engaged = (facebook.posts || []).reduce((a, pp) => a + (pp.engaged || 0), 0);
    rows.push(sourceRow({
      id: 'facebook', label: 'Facebook',
      visits: facebook.page?.totalViews ?? null,
      impressions: reach || (facebook.page?.totalViews ?? null),
      clicks: engaged || null,
    }));
  }

  if (instagram?.configured && instagram.account) {
    rows.push(sourceRow({
      id: 'instagram', label: 'Instagram',
      visits: instagram.account.totalImpressions ?? null,
      impressions: instagram.account.totalReach ?? instagram.account.totalImpressions ?? null,
      clicks: (instagram.account.totalLikes || 0) + (instagram.account.totalComments || 0) || null,
    }));
  }

  if (youtube?.configured && youtube.channel) {
    rows.push(sourceRow({
      id: 'youtube', label: 'YouTube',
      visits: youtube.channel?.views ?? null,
      impressions: youtube.channel?.views ?? null,
      clicks: null,
    }));
  }

  if (tiktok?.configured && tiktok.account) {
    rows.push(sourceRow({
      id: 'tiktok', label: 'TikTok',
      visits: null,
      impressions: null,
      clicks: tiktok.account?.likes ?? null,
    }));
  }

  if (x?.configured && x.account) {
    rows.push(sourceRow({
      id: 'x', label: 'X',
      visits: null,
      impressions: null,
      clicks: null,
    }));
  }

  return rows;
}

export function socialConnectSummary() {
  const posts = readPublished();
  const byPlatform = {};
  for (const p of posts) {
    const key = p.platform.startsWith('facebook') ? 'facebook' : p.platform;
    const meta = platformMeta(key);
    byPlatform[key] = byPlatform[key] || { platform: key, label: meta.label, color: meta.color, posts: 0, reactions: 0, reach: 0 };
    byPlatform[key].posts += 1;
    byPlatform[key].reactions += (p.insights?.post_engaged_users || 0) + (p.insights?.reactions || 0);
    byPlatform[key].reach += (p.insights?.post_impressions_unique || 0);
  }

  let ga4Sources = [];
  let ga4Channels = [];
  let gscTotals = null;
  let facebookBuiltin = null;
  try {
    const ov = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'analytics', 'overview.json'), 'utf8').replace(/^\uFEFF/, ''));
    ga4Sources = ov.ga4?.sources || [];
    ga4Channels = ov.ga4?.channels || [];
    gscTotals = ov.gsc?.totals || null;
    facebookBuiltin = ov.facebook || null;
  } catch {}

  return {
    status: socialAuthStatus(),
    platformStats: Object.values(byPlatform),
    totalPosts: posts.length,
    ga4Sources,
    ga4Channels,
    gscTotals,
    facebookBuiltin,
  };
}
