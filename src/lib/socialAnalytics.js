import { CONFIG } from './config.js';
import { getSocialToken, socialAuthStatus } from './socialAuth.js';
import { readPublished } from './publisher.js';
import { fbPostInsights } from './social.js';
import { ga4Report, gscQuery, lastNDays } from './google.js';
import { readRuntimeJson } from './runtimeStore.js';

const FB = 'https://graph.facebook.com/v23.0';
const LI_API = 'https://api.linkedin.com/v2';
const X_API = 'https://api.x.com';
const YT_API = 'https://www.googleapis.com/youtube/v3';
const TT_API = 'https://open.tiktokapis.com/v2';
const THREADS_GRAPH = 'https://graph.threads.net/v1.0';

const PLATFORM_META = {
  'facebook-page': { label: 'Facebook', color: '#1877f2', short: 'facebook' },
  'facebook-group': { label: 'Facebook Groups', color: '#1877f2', short: 'facebook' },
  instagram: { label: 'Instagram', color: '#e4405f', short: 'instagram' },
  threads: { label: 'Threads', color: '#101010', short: 'threads' },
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

/**
 * Instagram — TWO requests, not one.
 *
 * MEASURED 2026-10-06. This asked for everything in a single call:
 *
 *   /{id}?fields=...,media.limit(25){id,caption,...,insights.metric(impressions,reach,...)}
 *
 * and then did `if (!acct.error)` and nothing else. That nested insights expansion
 * needs permissions the current token does not carry, so the WHOLE request 4xx'd
 * and the code silently produced `account: null` — discarding data that was
 * available the entire time. Proven by calling the API directly with the same
 * token:
 *
 *   GET /{id}?fields=id,username,followers_count,media_count   -> 200
 *   {"id":"17841401906536772","followers_count":118,"media_count":152,...}
 *
 * So 118 followers and 152 posts were being thrown away and the dashboard showed
 * "Connected — metrics pending permissions", which is not merely unhelpful, it is
 * a false statement about the cause.
 *
 * Now the identity/baseline request stands alone and its failure cannot take the
 * rich media metrics down with it. Reach/impressions are enrichment: if the token
 * cannot read them, the card still shows real followers and post counts and says
 * why the rest is missing.
 */
async function collectInstagram() {
  const ig = await getSocialToken('instagram');
  if (!ig.token || !ig.accountId) return { configured: false, platform: 'instagram' };
  const out = { configured: true, platform: 'instagram', label: 'Instagram', account: null };

  // Baseline: proven to work with the current token. Never let this be skipped.
  try {
    const acct = await fbGraph(
      `/${ig.accountId}?fields=id,username,followers_count,media_count`,
      ig.token,
    );
    if (acct?.error) {
      out.error = `${acct.error.message || 'Instagram account read failed'}${acct.error.code ? ` (code ${acct.error.code})` : ''}`;
    } else {
      out.account = {
        username: acct.username || '',
        followers: acct.followers_count ?? null,
        mediaCount: acct.media_count ?? null,
        totalReach: null,
        totalImpressions: null,
        totalLikes: null,
        totalComments: null,
      };
    }
  } catch (err) {
    out.error = String(err?.message || err);
  }

  // Enrichment: independent, and its failure is reported rather than hidden.
  if (out.account) {
    try {
      const media = await fbGraph(
        `/${ig.accountId}/media?fields=id,like_count,comments_count&limit=25`,
        ig.token,
      );
      if (media?.error) {
        out.account.reachNote = `Media metrics unavailable: ${media.error.message || 'not authorised for this token'}`;
      } else {
        const items = media.data || [];
        out.account.totalLikes = items.reduce((a, m) => a + (m.like_count || 0), 0);
        out.account.totalComments = items.reduce((a, m) => a + (m.comments_count || 0), 0);
        out.account.recentMediaCount = items.length;
        out.account.reachNote = items.length
          ? `Likes/comments from the ${items.length} most recent posts (Instagram does not expose reach or impressions to this token).`
          : 'No recent media returned.';
      }
    } catch (err) {
      out.account.reachNote = `Media metrics unavailable: ${String(err?.message || err)}`;
    }
  }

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
    } else {
      /*
       * MEASURED 2026-10-06. With the app-only X_API_TOKEN this endpoint returns:
       *
       *   HTTP 403 "Authenticating with OAuth 2.0 Application-Only is forbidden for
       *   this endpoint. Supported authentication types are [OAuth 1.0a User Context,
       *   OAuth 2.0 User Context]."
       *
       * That is not a permissions mix-up and it is not something a retry fixes. X
       * profile metrics REQUIRE a user-context token, so the honest report is that
       * no user token exists yet. The old `catch {}` plus the UI's generic
       * "metrics pending permissions" turned a definite, explainable state into a
       * vague one that read like a temporary hiccup.
       *
       * So the reason is named, and the fix is stated. This is the same blocked item
       * already tracked as `x-connect`: top up X API credits AND complete the OAuth
       * 2.0 user connect. Neither is a code change.
       */
      const detail = me?.detail || me?.title || me?.[0]?.detail || `HTTP ${meRes.status}`;
      out.error = String(detail).slice(0, 220);
      if (meRes.status === 403 && /application-only/i.test(String(detail))) {
        out.fix = 'X needs a USER token, not the app-only token. Complete the X connect in Settings -> Social. X API credits must also be topped up.';
        out.blocked = true;
      } else if (meRes.status === 402) {
        out.fix = 'X API credits are depleted (402). Top up the X developer account.';
        out.blocked = true;
      }
    }
  } catch (err) {
    out.error = String(err?.message || err);
  }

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

/**
 * TikTok.
 *
 * MEASURED 2026-10-06. Two bugs, one masking the other.
 *
 * 1. It POSTed to /v2/user/info/. That path is GET-only, so every call returned
 *    404 "Unsupported path(Janus)" — which the old `catch {}` threw away. The
 *    endpoint was never being reached.
 * 2. Once corrected to GET, the real answer appears:
 *      HTTP 401 {"error":{"code":"scope_not_authorized",
 *        "message":"The user did not authorize the scope required for completing this request."}}
 *
 *    The token is valid (it expires 2026-10-06T17:21Z) but was granted WITHOUT the
 *    user.info scope, because TikTok only asks for publishing scopes at consent.
 *
 * So TikTok genuinely is a permissions gap — but the app was reporting it as a 404
 * against a URL it should never have called, and the UI then guessed at the reason.
 * Both the correct method and the real reason are now surfaced, so the fix is
 * "reconnect TikTok and accept User Info", which is actionable.
 */
async function collectTikTok() {
  const tt = await getSocialToken('tiktok');
  if (!tt.token) return { configured: false, platform: 'tiktok' };
  const out = { configured: true, platform: 'tiktok', label: 'TikTok', account: null };

  try {
    const fields = 'open_id,union_id,display_name,follower_count,like_count,video_count';
    // GET, not POST. POST returns 404 "Unsupported path(Janus)" and hides the
    // real scope error behind it.
    const res = await fetch(`${TT_API}/user/info/?fields=${fields}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tt.token}` },
      signal: AbortSignal.timeout(20000),
    });
    const d = await res.json().catch(() => ({}));

    if (!res.ok) {
      const msg = d?.error?.message || `HTTP ${res.status}`;
      out.error = msg;
      if (d?.error?.code === 'scope_not_authorized' || res.status === 401) {
        out.fix = 'Reconnect TikTok in Settings -> Social and accept the "User Info" permission. The current token can publish but cannot read profile stats.';
      }
      return out;
    }

    const u = d.data?.user;
    if (u) {
      out.account = {
        displayName: u.display_name || '',
        followers: u.follower_count ?? null,
        likes: u.like_count ?? null,
        videos: u.video_count ?? null,
      };
    } else {
      out.error = 'TikTok returned no user object.';
    }
  } catch (err) {
    out.error = String(err?.message || err);
  }

  return out;
}

async function collectThreads() {
  const th = await getSocialToken('threads');
  if (!th.token) return { configured: false, platform: 'threads' };
  const out = { configured: true, platform: 'threads', label: 'Threads', account: null };

  try {
    // /me gives identity and bio. Threads does NOT publish follower counts or
    // impressions on a public field the way Facebook/Instagram do, so we take
    // what genuinely exists and let the UI say "not published" for the rest -
    // inventing a follower number here would be exactly the kind of claim we
    // cannot make.
    const meRes = await fetch(`${THREADS_GRAPH}/me?fields=id,username,name,threads_profile_picture_url&access_token=${encodeURIComponent(th.token)}`, {
      signal: AbortSignal.timeout(20000),
    });
    const me = await meRes.json().catch(() => ({}));

    let mediaCount = null;
    try {
      const tRes = await fetch(`${THREADS_GRAPH}/me/threads?fields=id&limit=25&access_token=${encodeURIComponent(th.token)}`, {
        signal: AbortSignal.timeout(20000),
      });
      const tj = await tRes.json().catch(() => ({}));
      if (!tj.error) {
        const data = tj.data || [];
        // A full page means "at least 25"; report the count we can actually see
        // rather than pretending it is the total.
        mediaCount = tj.paging?.next ? `25+` : data.length;
      }
    } catch {}

    if (me && !me.error) {
      out.account = {
        username: me.username || '',
        displayName: me.name || me.username || '',
        avatar: me.threads_profile_picture_url || '',
        mediaCount,
        followers: null,
        metricsNote: 'Threads does not publish follower or impression counts through its API.',
      };
    } else if (me?.error) {
      out.error = me.error.message;
    }
  } catch (err) {
    out.error = String(err?.message || err);
  }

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
  const [facebook, instagram, x, youtube, linkedin, tiktok, threads, ga4, gsc] = await Promise.all([
    collectFacebook(days).catch((e) => ({ configured: false, platform: 'facebook', error: e.message })),
    collectInstagram().catch((e) => ({ configured: false, platform: 'instagram', error: e.message })),
    collectX().catch((e) => ({ configured: false, platform: 'x', error: e.message })),
    collectYouTube().catch((e) => ({ configured: false, platform: 'youtube', error: e.message })),
    collectLinkedIn().catch((e) => ({ configured: false, platform: 'linkedin', error: e.message })),
    collectTikTok().catch((e) => ({ configured: false, platform: 'tiktok', error: e.message })),
    collectThreads().catch((e) => ({ configured: false, platform: 'threads', error: e.message })),
    collectGa4Channels(days),
    collectGsc(days),
  ]);

  const platforms = [facebook, instagram, x, youtube, linkedin, tiktok, threads].filter((p) => p?.configured);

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
    // readRuntimeJson, NOT a raw fs.readFileSync of the bundle. This function is
    // synchronous so it cannot await the durable Blob store, but the runtime
    // mirror is still correct on a warm instance and falls back to the seed
    // otherwise - the same answer as before, without reaching past the store that
    // every writer actually uses. /api/dashboard now fetches live regardless, so
    // this block is a secondary source rather than the only one.
    const ov = readRuntimeJson(['public', 'analytics', 'overview.json'], null);
    const payload = ov && ov.data ? ov.data : ov;
    if (payload) {
      ga4Sources = payload.ga4?.sources || [];
      ga4Channels = payload.ga4?.channels || [];
      gscTotals = payload.gsc?.totals || null;
      facebookBuiltin = payload.facebook || null;
    }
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
