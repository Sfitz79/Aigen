/**
 * outreach.js — auto lead follow-up outbox.
 *
 * Mandate #3: automatic lead generation + auto-send product/service info to
 * recipients. For every buyer-intent lead we file, we prepare a tailored
 * product/service message (photo-real advert principles, ONE complete system
 * price, UK English, real CTA) and send it automatically where a channel is
 * configured (WhatsApp Business first; Messenger when the page token is
 * available; otherwise it stays staged as "ready" for manual send).
 *
 * State: .local/outreach.json
 *   { items: [ { id, createdAt, platform, channel, to, leadSnippet, score,
 *                message, emailSubject, status: ready|sent|needs_action|error,
 *                sentAt, error } ], lastSendAt }
 *
 * Channels: whatsapp (Business API), messenger (page token), email (SMTP via
 * mail.js). Anything else is staged for manual action and never auto-sent.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG } from './config';
import { generateText } from './llm';
import { brandProofContext } from './brandProof';
import { whatsappSend, messengerSend, redditComment } from './social';
import { getSocialToken } from './socialAuth';
import { asciiSafe } from './text';
import { createSmartReply, createIntroComment } from './leadReplies';
import { sendEmail, mailConfig } from './mail';
import { isUkLead } from './pcIntent';

const OUTBOX_FILE = () => path.join(process.cwd(), '.local', 'outreach.json');

function readOutbox() {
  try {
    const data = JSON.parse(fs.readFileSync(OUTBOX_FILE(), 'utf8'));
    return { items: Array.isArray(data.items) ? data.items : [], lastSendAt: data.lastSendAt || null };
  } catch {
    return { items: [], lastSendAt: null };
  }
}

function writeOutbox(outbox) {
  try {
    fs.mkdirSync(path.dirname(OUTBOX_FILE()), { recursive: true });
    fs.writeFileSync(OUTBOX_FILE(), JSON.stringify(outbox, null, 2), 'utf8');
  } catch {}
}

function toE164(phone) {
  let p = String(phone || '').replace(/[^\d+]/g, '');
  if (!p) return '';
  if (p.startsWith('0')) p = '44' + p.slice(1); // UK local → intl
  if (!p.startsWith('+')) p = '+' + p;
  return p;
}

function leadKey(lead) {
  return lead.phone || lead.url || lead.groupId || lead.leadName || lead.messageSnippet || '';
}

/** Reddit thread URLs (mostly from the RSS lead feeds) — the public-post source we can reply on. */
const REDDIT_POST_RE = /reddit\.com\/r\/[^/]+\/comments\/([a-z0-9]+)/i;

function isPublicPost(lead) {
  return REDDIT_POST_RE.test(String(lead.url || ''));
}

async function generatePitch({ lead = {}, channel = 'whatsapp', prioritize = '' } = {}) {
  const snippet = String(lead.messageSnippet || '').slice(0, 300);
  const ref = brandProofContext();
  const ukCheck = isUkLead(lead);
  const uk = ukCheck.uk !== false;
  const money = uk ? 'GBP' : 'local currency';
  const budgetWish = /\u00a3?\s?(\d{2,5})|under\s?[\u00a3$€]\s?(\d{2,5})|budget.*?(\d{2,5})/i.exec(snippet);
  const budget = budgetWish ? Number(budgetWish[1] || budgetWish[2] || budgetWish[3]) : 0;

  const prio = prioritize || (budget >= 1500 ? 'high-end gaming PC' : budget >= 900 ? 'mid-range gaming PC' : 'great-value gaming PC');

  let themed;
  try {
    themed = await generateText({
      system: `You are the outreach assistant for pctechguyonline.com, a UK custom gaming PC builder. Write a short, natural, helpful outreach message in the brand's voice. UK English. No hype, no corporate jargon. Be genuinely useful. Reference what the prospect actually said. Include ONE clear CTA (see the product or get a quote). Never mention parts prices or itemised costs — always ONE complete system price. ${uk ? 'ALWAYS use the word "GBP" for money — never the £ symbol.' : 'This prospect is NOT in the UK — do not mention GBP or UK delivery; keep the pitch general and ask if they can order from the UK.'} ${ref}`,
      prompt: `Prospect message: "${snippet}"

Write a 45-60 word WhatsApp-style outreach message that:
- Acknowledges their specific need (${budget ? `budget around ${money} ${budget}` : 'their stated need'})
- Offers a ${prio} built to order, photo-real advert image on request, ONE complete price includes build/burn test/warranty${uk ? '' : ', international orders discussed separately'}
- Ends with a natural CTA: reply "pc" to get a tailored spec + price, or ask for our ready-to-ship list
Keep it warm and light, like a knowledgeable mate.`,
      temperature: 0.75,
      maxTokens: 260,
    });
  } catch {
    themed = '';
  }

  // Defensive: force ASCII (currency symbols + smart quotes can mangle in transit).
  if (themed) themed = asciiSafe(themed);

  if (themed && themed.trim().length > 15) return themed.trim();

  // Fallback template (no LLM needed) — still on-brand.
  return asciiSafe([
    'Hey, we saw you were looking for a gaming PC',
    budget ? `around the ${money} ${budget} mark.` : (uk ? '— great news, we build custom rigs to order in the UK.' : '— great news, we build custom rigs to order.'),
    'Every build comes as ONE complete price covering parts, build, burn test and warranty — no hidden extras.',
    'Want a tailored spec with a photo of the finished build? Just reply "pc" and we\'ll sort it.',
  ].join(' '));
}

/**
 * Stage a personalised outreach item for a lead.
 * Sends immediately if the channel is configured and autoSend !== false.
 * Pass `message` to use a pre-computed reply instead of the LLM pitch.
 */
export async function stageOutreach({ lead = {}, channel = 'whatsapp', autoSend = true, prioritize = '', message = null, kind = 'generic', subject = null, extra = {} } = {}) {
  const key = leadKey(lead);
  if (!key) return { ok: false, error: 'No reachable lead contact (phone/url/name) to stage outreach for.' };

  const defaultEmailSubject = channel === 'email' ? `Re: your ${kind === 'build' ? 'PC build' : kind === 'perf' ? 'PC question' : 'message'} at PCTechGuy Online` : null;
  const emailSubject = channel === 'email' ? (subject || defaultEmailSubject) : null;

  const outbox = readOutbox();
  const existing = outbox.items.find((it) => it.to === key && it.status !== 'sent' && it.status !== 'error');
  const reply = message || existing?.message || await generatePitch({ lead, channel, prioritize });

  const item = existing || {
    id: crypto.randomBytes(6).toString('hex'),
    createdAt: new Date().toISOString(),
    platform: lead.platform || 'rss',
    channel,
    to: key,
    leadSnippet: String(lead.messageSnippet || '').slice(0, 300),
    score: lead.score != null ? lead.score : 0,
    status: 'ready',
    message: reply,
    emailSubject,
    kind,
    ...extra,
  };
  if (!existing) outbox.items.unshift(item);
  writeOutbox(outbox);

  if (autoSend) {
    const sent = await sendItem(item);
    return { ok: sent.ok, item: { ...item, ...sent.item }, sent: sent.sent, error: sent.error };
  }
  return { ok: true, item, sent: false, note: 'Staged as ready (auto-send disabled).' };
}

async function sendItem(item) {
  const outbox = readOutbox();
  const target = outbox.items.find((it) => it.id === item.id);
  if (!target) return { ok: false, error: 'Item no longer in outbox.' };
  if (target.status === 'sent') return { ok: true, sent: true, item: target };

  try {
    let result;
    if (target.channel === 'whatsapp') {
      const to = toE164(target.to);
      if (!to) throw new Error('No valid phone number for WhatsApp send.');
      const t = await getSocialToken('whatsapp');
      result = await whatsappSend(t.phoneNumberId, to, target.message, t.token);
    } else if (target.channel === 'messenger') {
      const t = await getSocialToken('messenger');
      result = await messengerSend(t.pageId, target.to, target.message, t.pageToken || t.token);
    } else if (target.channel === 'email') {
      const to = String(target.to).replace(/^mailto:/i, '').trim();
      if (!to) throw new Error('No valid email address for send.');
      result = await sendEmail({
        to,
        subject: target.emailSubject || `Re: your message at PCTechGuy Online`,
        text: target.message,
      });
    } else {
      throw new Error(`Channel "${target.channel}" not auto-sendable yet. Send manually.`);
    }

    target.status = 'sent';
    target.sentAt = new Date().toISOString();
    target.raw = result && typeof result === 'object' ? JSON.stringify(result).slice(0, 200) : String(result).slice(0, 200);
    writeOutbox(outbox);
    return { ok: true, sent: true, item: target };
  } catch (error) {
    target.status = 'error';
    target.error = String(error?.message || error).slice(0, 300);
    writeOutbox(outbox);
    return { ok: false, sent: false, error: target.error, item: target };
  }
}

/**
 * Stage outreach for a scored CSV lead. Uses channel='manual' so sendStaged
 * skips it (no phone number to WhatsApp). 
 *   - Public post (Reddit thread): stage a low-key public intro COMMENT that the
 *     autoReplyPublicPosts job posts on the thread as soon as Reddit is connected.
 *   - Otherwise: a DM-style pitch is generated for Simon to action via the
 *     Outreach panel or manually (forum reply, DM, etc.).
 */
export async function stageLeadFromCsv(csvLead) {
  const lead = {
    platform: csvLead.platform || 'rss',
    source: csvLead.source || 'buyer-intent',
    leadName: csvLead.leadName || '',
    url: csvLead.url || '',
    groupId: csvLead.groupId || '',
    groupName: csvLead.groupName || '',
    messageSnippet: csvLead.messageSnippet || '',
    score: csvLead.score != null ? Number(csvLead.score) : 0,
    status: 'new',
  };
  if (isPublicPost(lead)) {
    const intro = createIntroComment();
    return stageOutreach({
      lead,
      channel: 'manual',
      autoSend: false,
      kind: 'comment',
      message: intro.reply,
      extra: { mode: 'comment', postUrl: lead.url },
    });
  }
  return stageOutreach({ lead, channel: 'manual', autoSend: false, kind: 'forum-reply' });
}

/**
 * Auto-post the staged public intro comments (mode='comment') on their source
 * threads. Today that means Reddit (token via Settings → Social → Reddit).
 * Items stay 'ready' while Reddit is not connected — they post the moment it is,
 * so nothing is lost and nothing errors out pointlessly. `sendStaged` skips
 * these (channel is 'manual'), so this is the sole place they get dispatched.
 */
export async function autoReplyPublicPosts() {
  const outbox = readOutbox();
  const comments = outbox.items.filter((it) => it.mode === 'comment' && it.status === 'ready');
  if (!comments.length) return { ok: true, attempted: 0, posted: 0, errored: 0, notConnected: 0, note: 'No public intro comments waiting.' };

  let token = null;
  try {
    const t = await getSocialToken('reddit');
    token = t?.token || null;
  } catch {
    token = null;
  }
  if (!token) {
    return { ok: true, attempted: comments.length, posted: 0, errored: 0, notConnected: comments.length, note: `Reddit not connected - ${comments.length} intro comment(s) staged and ready to auto-post.` };
  }

  let posted = 0;
  let errored = 0;
  for (const item of comments) {
    try {
      const res = await redditComment({ postUrl: item.postUrl || item.to, text: item.message }, token);
      const target = outbox.items.find((it) => it.id === item.id);
      if (!target) continue;
      target.status = 'sent';
      target.sentAt = new Date().toISOString();
      target.commentId = res.id || '';
      target.raw = `posted on ${res.parent || item.postUrl}`;
      posted++;
    } catch (error) {
      const target = outbox.items.find((it) => it.id === item.id);
      if (!target) continue;
      target.status = 'error';
      target.error = String(error?.message || error).slice(0, 300);
      errored++;
    }
  }
  writeOutbox(outbox);
  return {
    ok: true,
    attempted: comments.length,
    posted,
    errored,
    notConnected: 0,
    note: `Auto-posted ${posted} intro comment(s)${errored ? ` (${errored} failed)` : ''}.`,
  };
}

/** Send every outbox item whose channel is auto-sendable (whatsapp/messenger/email).
 *  Email items only auto-send when mail auto-reply is switched on (MAIL_AUTOREPLY=1);
 *  otherwise they stay staged for one-click review/send on the Mail tab.
 *  Manual-channel items stay staged for human action. */
const AUTO_SEND_CHANNELS = new Set(['whatsapp', 'messenger', 'email']);
export async function sendStaged({ channel = null } = {}) {
  const autoReplyOn = channel === 'email' || mailConfig().autoReply;
  const outbox = readOutbox();
  const items = outbox.items.filter(
    (it) =>
      it.status === 'ready' &&
      AUTO_SEND_CHANNELS.has(it.channel) &&
      (it.channel !== 'email' || autoReplyOn) &&
      (!channel || it.channel === channel)
  );
  if (!items.length) return { ok: true, attempted: 0, sent: 0, results: [] };

  const results = [];
  let sentCount = 0;
  for (const item of items) {
    const res = await sendItem(item);
    if (res.sent) sentCount++;
    results.push({ id: item.id, ok: res.ok, sent: res.sent, error: res.error });
  }
  outbox.lastSendAt = new Date().toISOString();
  writeOutbox(outbox);
  return { ok: true, attempted: items.length, sent: sentCount, results };
}

/** Read outbox for the UI / dashboard. */
export function readOutreachState() {
  return readOutbox();
}

/** Auto-reply to a WhatsApp buyer-intent message (called from webhook). */
export async function autoReplyWhatsApp({ from, message, profileName = '' }) {
  const intent = /(looking for|want(?:ing)? to (buy|build|get|upgrade)|need(?: a| help| one)?|help me|recommend|best (gaming )?pc|build me|put together|upgrade|buying|first (gaming )?pc|new (gaming )?pc|budget|price|under \u00a3|under \$|worth it|good deal|pc for (gaming|editing|streaming)|rig for|offer|discount|running slow|slow pc|low fps|fps drop|lags|lagging|stuttering|stutter)/i.test(String(message || ''));
  if (!intent) return { ok: true, replied: false, reason: 'Not buyer intent.' };

  const lead = { platform: 'whatsapp', leadName: profileName || from, messageSnippet: message, phone: from, source: 'webhook-auto' };

  // Instant on-brand replies first: real build for build intent, Optimizer Pro
  // for slow/lag intent, then the generic LLM pitch as fallback.
  try {
    const smart = await createSmartReply(message);
    if (smart.ok && smart.reply) {
      const staged = await stageOutreach({ lead, channel: 'whatsapp', autoSend: true, message: smart.reply, kind: smart.intent });
      return { ok: true, replied: staged.sent, staged: staged.item?.id || null, kind: smart.intent, error: staged.error || '' };
    }
    if (!smart.ok) {
      // Builder unreachable — fall through to the LLM pitch rather than silence.
    }
  } catch {
    // Fall through to the LLM pitch on any engine error.
  }

  const staged = await stageOutreach({ lead, channel: 'whatsapp', autoSend: true });
  return { ok: true, replied: staged.sent, staged: staged.item?.id || null, error: staged.error || '' };
}

export default { stageOutreach, sendStaged, readOutreachState, autoReplyWhatsApp, stageLeadFromCsv, autoReplyPublicPosts };