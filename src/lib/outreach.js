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
import { CONFIG, dataFile } from './config.js';
import { makeDurable } from './durable.js';
import path from 'node:path';
import crypto from 'node:crypto';
import { generateText } from './llm.js';
import { brandProofContext } from './brandProof.js';
import { whatsappSend, messengerSend, redditComment } from './social.js';
import { getSocialToken } from './socialAuth.js';
import { asciiSafe } from './text.js';
import { createSmartReply, createIntroComment, classifySolicitation } from './leadReplies.js';
import { sendEmail, mailConfig } from './mail.js';
import { matchesJunkRule } from './junkRules.js';
import { isUkLead } from './pcIntent.js';

const OUTBOX_FILE = () => dataFile('outreach.json');

/*
 * DURABLE OUTBOX.
 *
 * Measured 2026-10-01: the Owner Portal's "Send approved queue" reported
 * `ok:true, attempted:0` and looked broken. It was not broken - the queue was
 * EMPTY. Production had ready=0 / readyItems=0 while this machine held 120 items
 * of which 50 were status=ready. The outbox lived in a per-instance ephemeral
 * path, so on Vercel it was empty on every cold start. 50 ready items is live
 * sales pipeline, so this was revenue, not housekeeping.
 *
 * Same shape as the org chart and the draft queue: the synchronous read/write
 * pair is preserved (16 readInbox-style call sites) and makeDurable puts Neon
 * behind it. primeOutreach() at the top of a handler, flushOutreach() after a
 * mutation. Both are no-ops without DATABASE_URL.
 */
function readOutboxLocal() {
  try {
    const data = JSON.parse(fs.readFileSync(OUTBOX_FILE(), 'utf8').replace(/^\uFEFF/, ''));
    return { items: Array.isArray(data.items) ? data.items : [], lastSendAt: data.lastSendAt || null };
  } catch {
    return { items: [], lastSendAt: null };
  }
}

function writeOutboxLocal(outbox) {
  try {
    fs.mkdirSync(path.dirname(OUTBOX_FILE()), { recursive: true });
    fs.writeFileSync(OUTBOX_FILE(), JSON.stringify(outbox, null, 2), 'utf8');
  } catch { /* local copy is best-effort; the durable write is reported by flushOutreach */ }
}

const durableOutreach = makeDurable({
  key: 'outreach',
  readLocal: readOutboxLocal,
  writeLocal: writeOutboxLocal,
  seed: { items: [], lastSendAt: null },
});

/** Load the durable outbox into memory. Await at the top of a handler. */
export const primeOutreach = () => durableOutreach.prime();
/** Await queued durable writes. Await after any mutation. */
export const flushOutreach = () => durableOutreach.flush();

function readOutbox() {
  const v = durableOutreach.read();
  return {
    items: Array.isArray(v?.items) ? v.items : [],
    lastSendAt: v?.lastSendAt || null,
  };
}

function writeOutbox(outbox) {
  durableOutreach.write({ items: Array.isArray(outbox?.items) ? outbox.items : [], lastSendAt: outbox?.lastSendAt || null });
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
  const budget = parseBudgetFromSnippet(snippet);
  // If a budget signal exists but the figure couldn't be parsed (truncated snippet,
  // decimal/range like "more than £8xx" cut off), never let the model invent a price.
  const budgetSignalNoPrice = !budget && /(?:under|less than|around|about|more than|max(?:imum)?|budget|spend|spent|limit|priced?)\s?[\u00a3$€]?/i.test(snippet) && /[\u00a3$€]|\b(?:gbp|usd|eur|k)\b/i.test(snippet);

  const prio = prioritize || (budget >= 1500 ? 'high-end gaming PC' : budget >= 900 ? 'mid-range gaming PC' : 'great-value gaming PC');

  let themed;
  try {
    themed = await generateText({
      system: `You are the outreach assistant for pctechguyonline.com, a UK custom gaming PC builder. Write a short, natural, helpful outreach message in the brand's voice. UK English. No hype, no corporate jargon. Be genuinely useful. Reference what the prospect actually said. Include ONE clear CTA (see the product or get a quote). Never mention parts prices or itemised costs — always ONE complete system price. ${uk ? 'ALWAYS use the word "GBP" for money — never the £ symbol.' : 'This prospect is NOT in the UK — do not mention GBP or UK delivery; keep the pitch general and ask if they can order from the UK.'} ${budgetSignalNoPrice ? 'The prospect mentioned a budget/spend level but the exact figure is unknown — do NOT quote any specific GBP price in the message; mention the build comes at one complete price and invite them to ask for it.' : ''} ${ref}`,
      prompt: `Prospect message: "${snippet}"

Write a 45-60 word WhatsApp-style outreach message that:
- Acknowledges their specific need (${budget ? `budget around ${money} ${budget}` : budgetSignalNoPrice ? 'their stated budget level (figure not given)' : 'their stated need'})
- Offers a ${prio} built to order, photo-real advert image on request, ONE complete price includes build/burn test/warranty${uk ? '' : ', international orders discussed separately'}
- Ends with a natural CTA: reply "pc" to get a tailored spec + price, or ask for our ready-to-ship list
${budgetSignalNoPrice ? '- Never quote a specific price figure in the message.\n' : ''}Keep it warm and light, like a knowledgeable mate.`,
      temperature: 0.75,
      maxTokens: 260,
    });
  } catch {
    themed = '';
  }

  // Defensive: force ASCII (currency symbols + smart quotes can mangle in transit).
  if (themed) themed = asciiSafe(themed);

  // Brand-integrity guard: never let the model invent a budget/price the prospect
  // didn't state. If a known budget was parsed, any GBP figure the pitch quotes
  // must plausibly match it — otherwise drop to the safe template.
  if (themed && budget) {
    const quotedNum = quotedFigureNum(themed);
    if (quotedNum !== null) {
      const sane = quotedNum >= budget * 0.5 && quotedNum <= budget * 1.5;
      if (!sane) themed = '';
    }
  } else if (themed && budgetSignalNoPrice) {
    if (quotedFigureNum(themed) !== null) themed = '';
  }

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
  const junk = matchesJunkRule({ url: lead.url || '', text: lead.messageSnippet || '' });
  if (junk) return { ok: false, error: `Ignored — matches junk rule (${junk.id})`, junk: junk.id };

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
 *
 * 2026-09 Reddit closed self-serve API app creation (RBP policy). This lane is
 * STANDING DOWN by default: REDDIT_AUTO_REPLY is 'off' unless the owner flips
 * it to 'on' AND connects a token — so the workforce doesn't chatter "Reddit
 * not connected" at every tick while the manual paste-lane (CTA in Owner
 * Portal) does the job. Set autoReply=false when calling to skip entirely.
 */
export async function autoReplyPublicPosts({ autoReply = null } = {}) {
  const enabled = autoReply != null
    ? autoReply
    : String(CONFIG.redditAutoReply || 'off').toLowerCase() === 'on';
  const outbox = readOutbox();
  const comments = outbox.items.filter((it) => it.mode === 'comment' && it.status === 'ready');
  if (!comments.length) return { ok: true, attempted: 0, posted: 0, errored: 0, notConnected: 0, note: 'No public intro comments waiting.' };
  if (!enabled) {
    return { ok: true, attempted: 0, posted: 0, errored: 0, notConnected: 0, parked: comments.length, note: `Reddit auto-reply standing down (REDDIT_AUTO_REPLY=off) - ${comments.length} comment(s) parked for manual paste via the Owner Portal CTA.` };
  }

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

/* ------------------------------------------------------------------ */
/* Quality gate — junk/misfiled items must never be auto-sent.         */
/* ------------------------------------------------------------------ */

/**
 * Classify an outreach item as junk (or not). Inbox scans filed bulk
 * newsletters, CSS/MIME scrapes and system notifications as 'email' leads
 * before the isBulkEmail gate existed (emailScan.js). Those must never be
 * sent — they are not buyers, and opening them to outreach would torch the
 * sender reputation and the 100% 5-star brand. Reddit thread fetch junk
 * (raw HTML/CSS as a snippet) is flagged the same way.
 * @returns {{ junk: boolean, reason?: string }}
 */
export function classifyJunk(item = {}) {
  const snippet = String(item.leadSnippet || '');
  const message = String(item.message || '');
  const to = String(item.to || '');
  const hay = `${snippet}\n${message}\n${to}`;

  // Solicitation FIRST, and on `snippet` alone - never on `hay`.
  //
  // `message` is our own drafted reply, not the lead's words, and our replies
  // mirror whatever the lead said: one staged draft reads "I noticed you're
  // looking to address some reviews and boost perceptions" because that is what
  // the lead asked about. Matching our own copy would flag genuine buyers with
  // whatever phrase they happened to use.
  //
  // It runs before the MIME rules so the skip note says WHY ("review/reputation
  // management vendor") instead of "MIME boundary — raw email envelope", which
  // is true but tells the Boss nothing about the three real items in the queue.
  const solicitation = classifySolicitation(snippet);
  if (solicitation.solicitation) return { junk: true, reason: solicitation.reason };

  const newsletterDomain = /(beehiiv|therundown|substack|sendinblue|mailchimp|klaviyo|constantcontact|mailer?lite|activecampaign|getresponse|aweber|convertkit|emma)/i.test(to);
  const noReply = /(^|\b)(no-?reply|donotreply|newsletter|news|weekly|daily|info|support)@/i.test(to);

  const bulkMarkers = [
    ['@font-face', 'CSS font-scrape — not a lead (raw page/feed junk)'],
    ['--_000_', 'MIME boundary — raw email envelope, not a lead'],
    ['Content-Type:', 'raw email headers — not a lead'],
    ['Account Activity:', 'system/security notification — not a lead'],
    ['New Sign-In detected', 'security notification — not a lead'],
    ['unsubscribe', 'bulk marketing — not a lead'],
    ['you\u2019ve successfully sent a payment', 'payment receipt — not a lead'],
    ["you've successfully sent a payment", 'payment receipt — not a lead'],
    ['Receipt for your payment', 'payment receipt — not a lead'],
    ['Receipt for your purchase', 'payment receipt — not a lead'],
    ['payment was successful', 'payment transaction — not a lead'],
    ['updates your email preferences', 'bulk marketing — not a lead'],
    ['view this email in your browser', 'bulk marketing — not a lead'],
    ['<style', 'raw HTML/CSS — not a lead'],
    ['window.__', 'script/scrape junk — not a lead'],
  ];
  for (const [marker, reason] of bulkMarkers) {
    if (hay.includes(marker)) return { junk: true, reason };
  }
  // Hex MIME boundaries look like --00000000000011e04d065b84544b (Gmail's boundary prefix).
  if (/(^|\r?\n)--[a-f0-9]{10,}(\s|$)/i.test(hay)) return { junk: true, reason: 'MIME boundary — raw email envelope, not a lead.' };
  // Outlook/WinMail boundary lines look like --_000_DU0P192MB... != headings.
  if (/(^|\r?\n)--_000_[A-Z0-9]/i.test(hay)) return { junk: true, reason: 'MIME boundary — raw email envelope, not a lead.' };

  // High-signal newsletter senders always junk (even with no explicit marker).
  if (newsletterDomain) return { junk: true, reason: 'Newsletter service sender — not a lead.' };
  if (noReply) return { junk: true, reason: 'No-reply/system sender — not a lead.' };

  // A message that is basically one giant URL blob (scrape of a deals feed).
  const urlSquash = message.replace(/https?:\/\/\S+/g, '');
  if (urlSquash.length < 20 && message.length > 80 && (message.match(/https?:\/\//g) || []).length >= 3) {
    return { junk: true, reason: 'URL-blob scrape — not a lead.' };
  }

  return { junk: false };
}

/**
 * Run the quality gate over every 'ready' item. Junk is moved to 'skipped'
 * with a reason so the gate result is visible and reversible. Returns counts
 * per score bucket too, so the owner sees what is genuinely sendable now.
 */
export function applyQualityGate() {
  const outbox = readOutbox();
  let skipped = 0;
  let kept = 0;
  const skipNotes = [];
  for (const it of outbox.items) {
    if (it.status !== 'ready') continue;
    if (it.skipNote) {
      // Already gate-skipped previously (kept for audit) — leave status alone.
      continue;
    }
    const verdict = classifyJunk(it);
    if (verdict.junk) {
      it.status = 'skipped';
      it.skippedAt = new Date().toISOString();
      it.skipNote = `Quality gate: ${verdict.reason}`;
      skipNotes.push({ to: it.to, reason: verdict.reason });
      skipped++;
    } else {
      kept++;
    }
  }
  writeOutbox(outbox);

  const ready = outbox.items.filter((i) => i.status === 'ready');
  return {
    ok: true,
    checked: outbox.items.filter((i) => i.status === 'ready' || i.skipNote).length,
    skipped,
    kept,
    skipNotes: skipNotes.slice(0, 25),
    remainingReady: ready.length,
    sendable: ready.filter((i) => ['whatsapp', 'messenger', 'email'].includes(i.channel)).length,
    manual: ready.filter((i) => i.channel === 'manual').length,
  };
}

/**
 * Owner-approved send. Only 'ready' items whose channel is actually
 * auto-sendable (whatsapp/messenger/email) are dispatched; junk and manual
 * channel items are reported, never sent. Optionally restrict to a subset of
 * ids (from the Owner Portal review list).
 */
export async function sendApprovedItems({ ids = [], channel = null } = {}) {
  const idSet = new Set((Array.isArray(ids) ? ids : []).map(String));
  const outbox = readOutbox();
  const candidates = outbox.items.filter(
    (it) =>
      it.status === 'ready' &&
      ['whatsapp', 'messenger', 'email'].includes(it.channel) &&
      (!channel || it.channel === channel) &&
      (idSet.size === 0 || idSet.has(it.id))
  );

  const results = [];
  let sent = 0;
  for (const item of candidates) {
    const verdict = classifyJunk(item);
    if (verdict.junk) {
      const target = outbox.items.find((i) => i.id === item.id);
      if (target) {
        target.status = 'skipped';
        target.skipNote = `Owner-review send blocked by quality gate: ${verdict.reason}`;
        writeOutbox(outbox);
      }
      results.push({ id: item.id, to: item.to, ok: false, sent: false, blocked: true, error: verdict.reason });
      continue;
    }
    // Brand-integrity gate (price): never send a message quoting a price that is
    // not defensible against the parsed budget (prevents hallucinated model-number
    // prices like "£6700" leaking to a live channel).
    const price = priceReviewItem(item);
    if (!price.sane) {
      results.push({ id: item.id, to: item.to, ok: false, sent: false, blocked: true, error: price.reason });
      continue;
    }
    const res = await sendItem(item);
    if (res.sent) sent++;
    results.push({ id: item.id, to: item.to, ok: res.ok, sent: res.sent, error: res.error || null });
  }
  outbox.lastSendAt = new Date().toISOString();
  writeOutbox(outbox);
  return { ok: true, attempted: candidates.length, sent, results };
}

/** Mark a single item skipped (owner decision) or restore it to ready (un-skip). */
export function setOutreachItemSkipped(id, { skip = true, note = '' } = {}) {
  const outbox = readOutbox();
  const item = outbox.items.find((i) => i.id === id);
  if (!item) return { ok: false, error: 'Item not found.' };
  if (skip) {
    if (item.status === 'sent') return { ok: false, error: 'Already sent — cannot skip.' };
    item.status = 'skipped';
    item.skippedAt = new Date().toISOString();
    item.skipNote = String(note || '').slice(0, 300) || 'Skipped by owner in Owner Portal.';
  } else {
    item.status = 'ready';
    item.skippedAt = '';
    item.skipNote = '';
  }
  writeOutbox(outbox);
  return { ok: true, item };
}

/** Parse a plausible budget out of a lead snippet (must be a real money/budget
 *  signal — NOT a bare model number). Handles "£800", "under £1,500", "$2k-2.5k",
 *  "budget around 900". Ignores deal-voucher amounts like "£30 off" / "£50 cashback".
 *  Shared with generatePitch + the repricer. */
export function parseBudgetFromSnippet(snippet = '') {
  const s = String(snippet).slice(0, 300);
  const g = /(?:under\s?)?[\u00a3$€]\s?(\d{1,3}(?:,\d{3})|\d+(?:\.\d+)?)\s?k?\b|\b(?:budget|max\s*budget|spend(?:ing)?|spent|limit|priced?)\b[^0-9$£€]{0,12}[\u00a3$€]?\s?(\d{2,5})\b/i.exec(s);
  if (!g) return 0;
  const hit = g[0];
  // Exclude deal/discount amounts: "£30 off", "£50 cashback/voucher/sign-up", "£x cheaper".
  if (/(?:off|save|saving|voucher|cashback|cheaper|sign\s?up|discount|promo)/i.test(hit)) return 0;
  const raw = g[1] || g[2] || '';
  let n = Number(raw.replace(/,/g, ''));
  if (!n) return 0;
  if (/[\u00a3$€]\s?\d[\d.,]*k\b/i.test(hit)) n *= 1000;
  return n;
}

// Any quoted currency figure the model could write: "GBP1,799.99", "£8k", "USD 500", "£1200".
const CURRENCY_FIGURE_RE = /\b(?:GBP|£|USD|EUR)\s?([0-9]{1,3}(?:,[0-9]{3})+|\d+(?:\.\d{1,2})?)(?:\s?k)?\b/i;

function quotedFigureNum(text) {
  const m = CURRENCY_FIGURE_RE.exec(String(text || ''));
  if (!m) return null;
  let n = Number(m[1].replace(/,/g, ''));
  if (/k\s*$/i.test(m[0])) n *= 1000;
  return n;
}

/** Does a stored outreach message quote a price that can be defended against the
 *  parsed budget? Returns { quote, budget, sane } or performance. */
export function priceReviewItem(it = {}) {
  const budget = parseBudgetFromSnippet(it.leadSnippet);
  const msg = String(it.message || '');
  const quotedNum = quotedFigureNum(msg);
  if (quotedNum === null) return { quote: null, budget, sane: true, reason: 'No price quoted.' };
  if (!budget) return { quote: quotedNum, budget, sane: false, reason: `Price ${quotedNum} quoted but no budget signal in snippet — cannot defend.` };
  const sane = quotedNum >= budget * 0.5 && quotedNum <= budget * 1.5;
  return { quote: quotedNum, budget, sane, reason: sane ? 'Price aligns with parsed budget.' : `Price ${quotedNum} does not align with parsed budget ${budget}.` };
}

/**
 * Regenerate stored 'ready' outreach messages whose quoted price is not
 * defensible against the parsed budget (or quote a price with no budget at all).
 * Re-runs the fixed generatePitch so no hallucinated model-number prices survive.
 */
export async function repriceReadyMessages({ force = false, limit = 20 } = {}) {
  const outbox = readOutbox();
  const target = outbox.items.filter((i) => i.status === 'ready');
  let regenerated = 0, reviewed = 0, skipped = 0, failed = 0;
  const results = [];
  for (const it of target) {
    const review = priceReviewItem(it);
    const needsWork = force || !review.sane;
    if (!needsWork) { reviewed++; continue; }
    if (limit > 0 && results.length >= limit) break;
    try {
      const lead = { url: it.to, messageSnippet: it.leadSnippet, platform: it.platform || 'rss' };
      const fresh = await generatePitch({ lead, channel: it.channel === 'manual' ? 'whatsapp' : it.channel, prioritize: '' });
      if (fresh && fresh.trim().length > 15) {
        it.message = fresh;
        it.regeneratedAt = new Date().toISOString();
        it.priceNote = `Repriced: ${review.reason}`;
        regenerated++;
        results.push({ to: it.to, ok: true, from: review.quote || null, budget: review.budget });
      } else {
        // No usable repitched text — don't leave a broken message, park to manual review.
        it.status = 'skipped';
        it.skippedAt = new Date().toISOString();
        it.skipNote = `Repricing failed — review (${review.reason})`;
        skipped++;
        results.push({ to: it.to, ok: false, error: 'Regeneration returned no usable text.' });
      }
    } catch (e) {
      failed++;
      results.push({ to: it.to, ok: false, error: String(e?.message || e) });
    }
  }
  writeOutbox(outbox);
  return {
    ok: true,
    scanned: target.length,
    regenerated,
    reviewed,
    skipped,
    failed,
    priceChecked: target.map((i) => ({ to: i.to, ...priceReviewItem(i) })).slice(0, 30),
    results: results.slice(0, 30),
  };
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

export default {
  stageOutreach,
  sendStaged,
  readOutreachState,
  autoReplyWhatsApp,
  stageLeadFromCsv,
  autoReplyPublicPosts,
  classifyJunk,
  applyQualityGate,
  sendApprovedItems,
  setOutreachItemSkipped,
  repriceReadyMessages,
};