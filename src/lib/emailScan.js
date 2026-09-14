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

import { mailConfig, isMailConfigured, readInbox, mailState, updateMailState } from './mail';
import { appendLead } from './leads';
import { stageOutreach } from './outreach';
import { classifyLeadIntent, createSmartReply } from './leadReplies';
import { isPcLead } from './pcIntent';

const MAX_SCAN = 80;

/**
 * Run one inbox lead-scan pass. Idempotent + brand-safe.
 * @returns {Promise<{status, configured:boolean, scanned, filed, replied, staged, skippedDupes, clean, note}>}
 */
export async function runEmailScan({ force = false } = {}) {
  const cfg = mailConfig();
  if (!cfg.configured) {
    return { status: 'ok', configured: false, scanned: 0, filed: 0, replied: 0, staged: 0, skippedDupes: 0, clean: 0, note: 'Mailbox not configured yet — add a mail account on the Mail tab.' };
  }

  const st = mailState();
  let msgs = [];
  try {
    msgs = await readInbox({ max: MAX_SCAN, sinceDays: cfg.scanSinceDays });
  } catch (error) {
    updateMailState({ lastError: String(error?.message || error).slice(0, 300), lastScanAt: new Date().toISOString(), lastNote: 'connect failed', key: cfg.user });
    return { status: 'error', configured: true, scanned: 0, filed: 0, replied: 0, staged: 0, skippedDupes: 0, clean: 0, error: String(error?.message || error).slice(0, 300), note: 'Email scan failed to connect: ' + String(error?.message || error).slice(0, 200) };
  }

  const seenSet = new Set(st.seen);
  let filed = 0;
  let replied = 0;
  let staged = 0;
  let skippedDupes = 0;
  let clean = 0;
  const handledKeys = [];

  for (const msg of msgs) {
    const key = msg.messageId || `uid:${msg.uid}`;
    if (seenSet.has(key)) {
      skippedDupes++;
      continue;
    }
    seenSet.add(key);
    handledKeys.push(key);

    const hasIntent = classifyLeadIntent(msg.text);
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

  const parts = [];
  if (filed) parts.push(`filed ${filed} email lead(s)`);
  if (replied) parts.push(`auto-replied ${replied}`);
  if (staged) parts.push(`staged ${staged} for review`);
  if (clean) parts.push(`${clean} non-PC/no-intent skipped`);
  if (skippedDupes) parts.push(`${skippedDupes} already seen`);
  return {
    status: 'ok',
    configured: true,
    scanned: msgs.length,
    filed,
    replied,
    staged,
    skippedDupes,
    clean,
    note: parts.length ? `Email scan: ${parts.join('; ')}.` : 'Email scan: no new buyer-intent mail found.',
  };
}

export default { runEmailScan };