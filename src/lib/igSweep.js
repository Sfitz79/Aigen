/**
 * igSweep.js — Instagram comment lead-mining.
 *
 * Reads recent comments on our own IG posts (Meta Graph API) and files UK/Eire
 * buying-intent ones into the CRM (leads.csv) via appendLead (identical gates
 * to every other lead source: PC-relevant + UK/Eire only). Pure read — this
 * module never replies to, likes or deletes anything on Instagram.
 *
 * IG DMs can't be polled via the plain Graph API (they arrive via Messaging
 * webhooks), so comments are the lean mining surface here.
 */

import { getSocialToken } from './socialAuth.js';
import { appendLead } from './leads.js';
import { isPcLead, isUkLead } from './pcIntent.js';

const GRAPH = 'https://graph.facebook.com/v21.0';
const DEFAULT_MEDIA = 15;
const DEFAULT_COMMENTS = 100;

async function graphFetch(path, token) {
  const res = await fetch(`${GRAPH}${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`, {
    signal: AbortSignal.timeout(45000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data?.error?.message || `Meta Graph HTTP ${res.status}`);
  return data;
}

export async function igRecentMedia(accountId, token, limit = DEFAULT_MEDIA) {
  const d = await graphFetch(`/${accountId}/media?fields=id,caption,permalink,timestamp,media_type&limit=${limit}`, token);
  return Array.isArray(d.data) ? d.data : [];
}

export async function igMediaComments(mediaId, token, limit = DEFAULT_COMMENTS) {
  const d = await graphFetch(`/${mediaId}/comments?fields=text,username,timestamp,from{id,username}&limit=${limit}`, token);
  return Array.isArray(d.data) ? d.data : [];
}

/**
 * One comment sweep across the account's recent media. Idempotent — appendLead
 * dedupes by (groupId|leadName|messageSnippet), so already-filed comments are
 * skipped.
 */
export async function runIgSweep({ maxMedia = DEFAULT_MEDIA, maxComments = DEFAULT_COMMENTS } = {}) {
  const social = await getSocialToken('instagram');
  if (!social?.token || !social?.accountId) {
    return { status: 'ok', configured: false, scanned: 0, filed: 0, note: 'Instagram not connected — no IG comment sweep.' };
  }

  let media = [];
  try {
    media = await igRecentMedia(social.accountId, social.token, maxMedia);
  } catch (error) {
    return { status: 'error', configured: true, scanned: 0, filed: 0, error: String(error?.message || error).slice(0, 300), note: 'IG comment sweep failed to fetch media.' };
  }

  let scanned = 0;
  let filed = 0;
  let ukRejected = 0;
  let pcRejected = 0;
  let dupes = 0;

  for (const m of media) {
    let comments = [];
    try {
      comments = await igMediaComments(m.id, social.token, maxComments);
    } catch {
      continue;
    }
    for (const c of comments) {
      if (!c || c.is_hidden) continue;
      const text = `@${c.username || 'ig-user'}: ${String(c.text || '').trim()}`;
      scanned++;
      const lead = {
        platform: 'instagram',
        source: 'ig-comments',
        leadName: c.username || 'ig-commenter',
        url: m.permalink || `https://instagram.com/${social.accountId}/`,
        groupId: m.id,
        groupName: 'Instagram @pctechguyonline',
        messageSnippet: text.slice(0, 300),
        status: 'new',
      };
      if (!isPcLead(lead)) { pcRejected++; continue; }
      if (!isUkLead(lead).uk) { ukRejected++; continue; }
      const res = appendLead(lead);
      if (res.ok && res.added) filed++;
      else if (res.ok && !res.added) dupes++;
    }
  }

  const parts = [];
  if (filed) parts.push(`filed ${filed} new UK/Eire buying-intent lead(s)`);
  if (dupes) parts.push(`${dupes} already filed`);
  if (pcRejected) parts.push(`${pcRejected} non-PC comment(s) skipped`);
  if (ukRejected) parts.push(`${ukRejected} non-UK/Eire comment(s) skipped`);
  return {
    status: 'ok',
    configured: true,
    scanned,
    filed,
    dupes,
    pcRejected,
    ukRejected,
    note: parts.length ? `IG comment sweep: ${scanned} comment(s) — ${parts.join('; ')}.` : 'IG comment sweep: no comments on recent posts.',
  };
}

export default { runIgSweep, igRecentMedia, igMediaComments };