/**
 * emailScan.js — inbox lead discovery + auto-reply orchestration.
 *
 * Reads unread inbox messages (mail.js), detects UK PC buyer intent, files
 * qualifying ones into the CRM CSV (leads.js) and stages an email-channel
 * outreach item (outreach.js). Replies come from the same smart engine the
 * WhatsApp/forum flows use (leadReplies.js): a real AI Builder build for
 * build intent, the PCTG System Optimizer Pro pitch for slow/FPS intent, and
 * the LLM outreach pitch otherwise.
 *
 * Auto-send policy: MAIL_AUTOREPLY=1 sends the reply immediately over SMTP
 * (outreach stageOutreach autoSend). Otherwise the reply sits in the outbox
 * as channel='email' ready for review/one-click send on the Mail tab. Read
 * only — messages are never marked read, dedupe is via .local/mail-state.json.
 */

import { mailConfig, isMailConfigured, readInbox, mailState, updateMailState } from './mail.js';
import { appendLead } from './leads.js';
import { stageOutreach, applyQualityGate } from './outreach.js';
import { classifyLeadIntent, createSmartReply } from './leadReplies.js';
import { isPcLead } from './pcIntent.js';

const MAX_SCAN = 80;

/**
 * Bulletproof the inbox gate against mass marketing/nurturing blasts.
 * A VapeClub Mailchimp newsletter once scored 80 as a PC lead — broad PC
 * tokens ("steam", "fan", "case") appear all over non-PC copy, and generic
 * buyer phrases ("offer", "discount") are marketing table-stakes. Bulk-send
 * markers win outright: they are never classified, never filed, never staged.
 */
export function isBulkEmail(text, subject = '') {
  const t = String(text || '');
  const s = String(subject || '');
  const bulk =
    /(mc_cid=|mc_eid=|sendinblue|mailchimp|unsubscribe|update your (email )?preferences|view (this|the) .* in (your )?browser|forward to a friend|no longer (wish|want) to|stop (receiving|getting) these|questions@|newsletters?@|biweekly|weekly digest|daily digest)/i;
  const subjectBulk = /(newsletter|digest|weekly|monthly|promo|sale now|new arrivals|deals? round|top pics?|featured|update from)/i;
  if (bulk.test(t) || subjectBulk.test(s)) return true;
  // Emails with 3+ commercial links but zero PC/vertical intent are blasts.
  const links = (t.match(/https?:\/\//g) || []).length;
  if (links >= 3 && !/pc\b|gaming|computer|build|gpu|cpu|rtx|ryzen|intel|ssd|repair|fps/i.test(t)) return true;
  return false;
}

/**
 * Automated / promotional sender gate — these addresses can never be buyers.
 * Notification, newsletter, no-reply, service@, transactional senders (banks,
 * gaming platforms, SaaS, delivery) and marketing-blast infrastructure must
 * never be filed as leads or staged for outreach. A real PC buyer emails from
 * a personal mailbox, not from "service@paypal.co.uk" or "reply@engage.amd.com".
 *
 * Deliberately CONSERVATIVE on generic role accounts (info@, hello@, sales@,
 * contact@): small businesses and B2B buyers genuinely write from those, so
 * content gates (isBulkEmail + classifyLeadIntent) decide, not this gate.
 */
const AUTOMATED_SENDER_RE =
  /(^|[._+@-])(no[.-]?reply|donotreply|newsletters?|notifications?|marketing|promo|promotions|updates?|alerts?|service|support|accounts?|billing|payments?|abuse|postmaster|privacy|security|sender|despatch|dispatch|engage|respond|reply|welcome|webmaster|unsubscribes?|bulk|broadcast|broadcaster|mailer|website|team)([._+@-]|$)/i;

export function isAutomatedSender(fromEmail = '', fromName = '') {
  const addr = String(fromEmail || '').trim();
  // Explicitly not a person, e.g. "X <no-reply@...>" or bare service addresses.
  if (AUTOMATED_SENDER_RE.test(addr)) return true;
  // Name-only fallback for the common alias pattern (e.g. "Capital One <...>").
  const name = String(fromName || '').trim().toLowerCase();
  if (/(no reply|notifications|newsletter|marketing|service team|support team|accounts team|billing team|payment team)/.test(name)) return true;
  return false;
}

/**
 * Run one inbox lead-scan pass. Idempotent + brand-safe.
 * @returns {Promise<{status, configured:boolean, scanned, filed, replied, staged, skippedDupes, clean, marketing, note}>}
 */
export async function runEmailScan({ force = false } = {}) {
  const cfg = mailConfig();
  if (!cfg.configured) {
    return { status: 'ok', configured: false, scanned: 0, filed: 0, replied: 0, staged: 0, skippedDupes: 0, clean: 0, marketing: 0, note: 'Mailbox not configured yet — add a mail account on the Mail tab.' };
  }

  const st = mailState();
  let msgs = [];
  try {
    msgs = await readInbox({ max: MAX_SCAN, sinceDays: cfg.scanSinceDays });
  } catch (error) {
    updateMailState({ lastError: String(error?.message || error).slice(0, 300), lastScanAt: new Date().toISOString(), lastNote: 'connect failed', key: cfg.user });
    return { status: 'error', configured: true, scanned: 0, filed: 0, replied: 0, staged: 0, skippedDupes: 0, clean: 0, marketing: 0, error: String(error?.message || error).slice(0, 300), note: 'Email scan failed to connect: ' + String(error?.message || error).slice(0, 200) };
  }

  const seenSet = new Set(st.seen);
  let filed = 0;
  let replied = 0;
  let staged = 0;
  let skippedDupes = 0;
  let clean = 0;
  let marketing = 0;
  // Inbound vendors replying to our own prospecting. Tracked with their reasons so
  // the skip is visible in the scan note instead of being indistinguishable from
  // "no intent".
  const solicitingReasons = new Set();
  const handledKeys = [];

  for (const msg of msgs) {
    const key = msg.messageId || `uid:${msg.uid}`;
    if (seenSet.has(key)) {
      skippedDupes++;
      continue;
    }
    seenSet.add(key);
    handledKeys.push(key);

    if (isBulkEmail(msg.text, msg.subject)) {
      marketing++;
      continue;
    }

    // Automated/notification/promotional senders can never be PC buyers —
    // "reply@engage.amd.com" and "service@paypal.co.uk" are not leads.
    if (isAutomatedSender(msg.fromEmail, msg.fromName)) {
      marketing++;
      continue;
    }

    const hasIntent = classifyLeadIntent(msg.text);
    if (hasIntent.solicitation) {
      // Counted, not silently dropped: a vendor pitch is a legitimate thing to
      // receive and the Boss should be able to see that it arrived and was
      // recognised as one.
      solicitingReasons.add(hasIntent.solicitation);
      continue;
    }
    if (!hasIntent || !hasIntent.intent) {
      clean++;
      continue;
    }
    if (!isPcLead({ messageSnippet: msg.text, leadName: msg.fromName, groupName: '' })) {
      clean++;
      continue;
    }

    const intentBoost = { build: 22, perf: 12, buyer: 12 };
    const score = Math.min(100, 58 + (intentBoost[hasIntent.intent] || 10));

    const appended = appendLead({
      platform: 'email',
      source: 'mail-inbox',
      leadName: msg.fromName || msg.fromEmail || 'inbox sender',
      url: `mailto:${msg.fromEmail || 'unknown'}`,
      groupId: '',
      groupName: 'Email inbox',
      messageSnippet: msg.text.slice(0, 300),
      status: 'new',
      phone: '',
      followup: '',
      score,
    });

    // Instant on-brand reply via the same engine as WhatsApp/forums.
    let reply = null;
    try {
      const smart = await createSmartReply(msg.text);
      if (smart.ok && smart.reply) reply = smart.reply;
    } catch {
      // fall through to the LLM pitch (generatePitch inside stageOutreach)
    }

    const stagedRes = await stageOutreach({
      lead: {
        platform: 'email',
        source: 'mail-inbox',
        leadName: msg.fromName || msg.fromEmail,
        url: `mailto:${msg.fromEmail || ''}`,
        groupName: 'Email inbox',
        messageSnippet: msg.text.slice(0, 300),
        score,
        status: 'new',
      },
      channel: 'email',
      autoSend: cfg.autoReply && !!reply,
      message: reply || undefined,
      kind: hasIntent.intent,
      subject: `Re: ${msg.subject || 'your message'}`,
    });

    if (stagedRes.ok) {
      if (stagedRes.sent) replied++;
      else if (stagedRes.item) staged++;
      filed++;
    }
  }

  const newSeen = [...st.seen, ...handledKeys].slice(-3000);
  updateMailState({
    seen: newSeen,
    lastScanAt: new Date().toISOString(),
    lastScanCount: msgs.length,
    lastFiled: filed,
    lastReplied: replied,
    lastNote: 'scan completed',
    lastError: '',
    key: cfg.user,
  });

  // Re-gate the queue after staging. Anything the junk classifier can prove is
  // not a buyer is moved ready -> skipped WITH its reason kept on the item, so
  // this is reversible and auditable rather than a silent discard. It closes the
  // gap that let three vendor pitches sit in 'ready' and get an auto-reply.
  let gate = null;
  try {
    gate = applyQualityGate();
  } catch (error) {
    console.error(`[email-scan] quality gate failed - ${error?.message || error}`);
  }

  const parts = [];
  if (filed) parts.push(`filed ${filed} email lead(s)`);
  if (replied) parts.push(`auto-replied ${replied}`);
  if (staged) parts.push(`staged ${staged} for review`);
  if (marketing) parts.push(`${marketing} marketing/newsletter skipped`);
  if (solicitingReasons.size) {
    parts.push(`${solicitingReasons.size} solicitation(s) skipped (${[...solicitingReasons].slice(0, 2).join('; ')})`);
  }
  if (clean) parts.push(`${clean} non-PC/no-intent skipped`);
  if (skippedDupes) parts.push(`${skippedDupes} already seen`);
  // Announce the gate either way. A silently skipped item is indistinguishable
  // from a lost one.
  if (gate) parts.push(`quality gate: ${gate.skipped} skipped, ${gate.remainingReady} still ready`);
  return {
    status: 'ok',
    configured: true,
    scanned: msgs.length,
    filed,
    replied,
    staged,
    skippedDupes,
    clean,
    marketing,
    soliciting: solicitingReasons.size,
    gate: gate
      ? { skipped: gate.skipped, kept: gate.kept, remainingReady: gate.remainingReady, skipNotes: gate.skipNotes.slice(0, 5) }
      : null,
    note: parts.length ? `Email scan: ${parts.join('; ')}.` : 'Email scan: no new buyer-intent mail found.',
  };
}

export default { runEmailScan };