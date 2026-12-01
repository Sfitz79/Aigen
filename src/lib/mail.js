/**
 * mail.js — mailbox engine (IMAP read + SMTP send).
 *
 * Provider-agnostic: works with any mailbox that exposes IMAP + SMTP
 * (123-reg, GoDaddy, Ionos, Fasthosts, Gmail app password, Google Workspace,
 * Zoho, Outlook/M365, etc). Config lives in Settings → Mail (or .env.local):
 *
 *   MAIL_IMAP_HOST, MAIL_IMAP_PORT (993), MAIL_SMTP_HOST, MAIL_SMTP_PORT (587),
 *   MAIL_USER, MAIL_PASS, MAIL_FROM, MAIL_FROM_NAME, MAIL_SECURE,
 *   MAIL_SCAN_SINCE_DAYS (7), MAIL_AUTOREPLY (0)
 *
 * This module is pure mail I/O — lead detection/replies live in emailScan.js
 * and the workforce job so there are no import cycles.
 */

import fs from 'node:fs';
import path from 'node:path';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
// This import was briefly trapped INSIDE the banner comment above, which left
// CONFIG and dataFile undeclared for the whole module. Nothing failed to parse
// and the module imported cleanly - it just threw ReferenceError the moment any
// function touched either name, which is why /api/mail/scan and /api/mail/send
// answered HTTP 500 with a ZERO-BYTE body instead of a JSON error. Caught by
// scripts/audit-commented-imports.mjs.
import { CONFIG, dataFile } from './config.js';

const MAIL_STATE_FILE = () => dataFile('mail-state.json');

export function mailConfig() {
  const cfg = {
    imapHost: String(CONFIG.mailImapHost || '').trim(),
    imapPort: Number(CONFIG.mailImapPort) || 993,
    smtpHost: String(CONFIG.mailSmtpHost || '').trim(),
    smtpPort: Number(CONFIG.mailSmtpPort) || 587,
    user: String(CONFIG.mailUser || '').trim(),
    pass: String(CONFIG.mailPass || ''),
    from: String(CONFIG.mailFrom || '').trim() || String(CONFIG.mailUser || '').trim(),
    fromName: String(CONFIG.mailFromName || '').trim() || 'PCTechGuy Online',
    secure: String(CONFIG.mailSecure) === '1',
    scanSinceDays: Math.max(1, Number(CONFIG.mailScanSinceDays) || 7),
    autoReply: String(CONFIG.mailAutoReply) === '1',
  };
  cfg.configured = !!(cfg.imapHost && cfg.user && cfg.pass && cfg.smtpHost);
  return cfg;
}

export function isMailConfigured() {
  return mailConfig().configured;
}

function imapClient(cfg) {
  return new ImapFlow({
    host: cfg.imapHost,
    port: cfg.imapPort,
    secure: cfg.imapPort === 993,
    auth: { user: cfg.user, pass: cfg.pass },
    logger: false,
    tls: { rejectUnauthorized: false },
  });
}

/* ----------------------------- mailbox state ----------------------------- */

export function mailState() {
  try {
    const data = JSON.parse(fs.readFileSync(MAIL_STATE_FILE(), 'utf8').replace(/^\uFEFF/, ''));
    return {
      seen: Array.isArray(data.seen) ? data.seen : [],
      lastScanAt: data.lastScanAt || null,
      lastScanCount: Number(data.lastScanCount) || 0,
      lastFiled: Number(data.lastFiled) || 0,
      lastReplied: Number(data.lastReplied) || 0,
      lastNote: data.lastNote || '',
      lastError: data.lastError || '',
      spans: data.spans || {},
      key: data.key || '',
    };
  } catch {
    return { seen: [], lastScanAt: null, lastScanCount: 0, lastFiled: 0, lastReplied: 0, lastNote: '', lastError: '', spans: {}, key: '' };
  }
}

export function updateMailState(patch) {
  try {
    const next = { ...mailState(), ...patch };
    if (next.seen.length > 3000) next.seen = next.seen.slice(-3000);
    fs.mkdirSync(path.dirname(MAIL_STATE_FILE()), { recursive: true });
    fs.writeFileSync(MAIL_STATE_FILE(), JSON.stringify(next, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------ body parsing ----------------------------- */

function decodeBuffer(buf, encoding, charset) {
  let data = buf;
  if (String(encoding || '').toLowerCase() === 'base64') {
    data = Buffer.from(String(buf).replace(/\s+/g, ''), 'base64');
  } else if (String(encoding || '').toLowerCase() === 'quoted-printable') {
    const str = String(buf).replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    data = Buffer.from(str, 'latin1');
  }
  const cs = String(charset || '').toLowerCase().replace(/["']/g, '');
  if (cs.startsWith('utf')) return data.toString('utf8').replace(/\u0000/gu, '');
  return data.toString('latin1');
}

/** Walk a BODYSTRUCTURE tree and return the best text leaf.  */
function findTextPart(struct, prefix = '') {
  if (!struct) return null;
  if (struct.type === 'text') {
    // Root single-part leaf is numbered "1"; nested leaves append .N
    const part = prefix || '1';
    return { part, subtype: String(struct.subtype || 'plain').toLowerCase(), encoding: struct.encoding, charset: struct.charset, type: struct.type };
  }
  if (Array.isArray(struct.parts)) {
    for (let i = 0; i < struct.parts.length; i++) {
      const res = findTextPart(struct.parts[i], prefix ? `${prefix}.${i + 1}` : `${i + 1}`);
      if (res) return res;
    }
  }
  return null;
}

/** Crude raw-source fallback for when structured part download fails. */
function extractFromRawSource(raw) {
  const src = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw || '');
  const parts = src.split(/\r?\n\r?\n/);
  parts.shift();
  const body = (parts.join('\n') || '').trim();
  let text = body;
  if (/^\s*<html|<!doctype html/i.test(body)) {
    text = body
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&#x2F;/gi, '/');
  }
  return text
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanBodyText(text) {
  return String(text || '')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 6000);
}

/* -------------------------------- reading -------------------------------- */

async function fetchMailText(client, msg) {
  // Prefer the text/plain leaf via its BODYSTRUCTURE path (falls back to
  // text/html if no plain part exists, then to raw source extraction).
  try {
    const leaf = findTextPart(msg.bodyStructure);
    if (leaf) {
      const dl = await client.download(msg.uid, { part: leaf.part }, { uid: true });
      const chunks = [];
      for await (const c of dl.content) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const body = decodeBuffer(Buffer.concat(chunks), leaf.encoding, leaf.charset);
      if (leaf.subtype === 'html') {
        const clean = body
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/gi, ' ')
          .replace(/&amp;/gi, '&')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/&quot;/gi, '"')
          .replace(/&#39;/gi, "'");
        return cleanBodyText(clean);
      }
      return cleanBodyText(body);
    }
  } catch {}
  return cleanBodyText(extractFromRawSource(msg.source));
}

/**
 * Read recent unread inbox messages.
 * @returns {Promise<Array<{ uid, messageId, subject, fromEmail, fromName, date, text }>>}
 */
export async function readInbox({ max = 80, sinceDays = null } = {}) {
  const cfg = mailConfig();
  if (!cfg.configured) throw new Error('Mailbox is not configured. Add an IMAP account on the Mail tab first.');
  const client = imapClient(cfg);
  const cutoff = new Date(Date.now() - (sinceDays || cfg.scanSinceDays) * 86400000);
  const out = [];
  try {
    await client.connect();
    await client.mailboxOpen('INBOX');
    const uids = await client.search({ seen: false, since: cutoff }, { uid: true });
    const list = Array.isArray(uids) ? uids : [];
    const take = list.slice(-Math.max(1, Math.min(max, list.length)));
    for await (const msg of client.fetch(take, { uid: true, envelope: true, bodyStructure: true, source: true }, { uid: true, maxBytes: 600000 })) {
      const env = msg.envelope || {};
      const from = (Array.isArray(env.from) && env.from[0]) || {};
      const text = await fetchMailText(client, msg);
      out.push({
        uid: msg.uid,
        messageId: String(env.messageId || '').trim(),
        subject: String(env.subject || '').trim() || '(no subject)',
        fromEmail: String(from.address || '').trim().toLowerCase(),
        fromName: String(from.name || from.address || '').trim(),
        date: env.date ? new Date(env.date).toISOString() : null,
        text,
      });
    }
    return out;
  } finally {
    await client.logout().catch(() => {});
  }
}

/** Walk a BODYSTRUCTURE tree and return downloadable file parts. */
function findAttachments(struct, prefix = '', out = []) {
  if (!struct) return out;
  const filename = String(struct.filename || struct.name || '').trim();
  const disposition = String(struct.disposition || '').toLowerCase();
  if (filename && (disposition === 'attachment' || disposition === 'inline' || struct.type !== 'text')) {
    out.push({
      part: prefix || '1',
      filename,
      contentType: `${String(struct.type || 'application').toLowerCase()}/${String(struct.subtype || 'octet-stream').toLowerCase()}`,
      size: Number(struct.size) || 0,
    });
    return out;
  }
  if (Array.isArray(struct.parts)) {
    for (let i = 0; i < struct.parts.length; i++) {
      findAttachments(struct.parts[i], prefix ? `${prefix}.${i + 1}` : `${i + 1}`, out);
    }
  }
  return out;
}

async function downloadAttachment(client, uid, attachment, maxBytes) {
  if (attachment.size > maxBytes) return { ...attachment, data: null, tooLarge: true };
  const dl = await client.download(uid, { part: attachment.part }, { uid: true });
  const chunks = [];
  let total = 0;
  for await (const chunk of dl.content) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) return { ...attachment, data: null, tooLarge: true };
    chunks.push(buf);
  }
  return { ...attachment, data: Buffer.concat(chunks), tooLarge: false };
}

/**
 * Read recent inbox messages INCLUDING attachment bytes. Used only by the
 * supplier price-feed importer; the lead scanner keeps using readInbox() so
 * it never pulls megabytes of trade spreadsheets during a sales scan.
 * Messages are not marked read.
 */
export async function readInboxWithFiles({ max = 80, sinceDays = null, maxBytes = null } = {}) {
  const cfg = mailConfig();
  if (!cfg.configured) throw new Error('Mailbox is not configured. Add an IMAP account on the Mail tab first.');
  const limitBytes = Math.max(1, Number(maxBytes) || Number(CONFIG.priceFeedMaxBytes) || 104857600);
  const client = imapClient(cfg);
  const cutoff = new Date(Date.now() - (sinceDays || cfg.scanSinceDays) * 86400000);
  const out = [];
  try {
    await client.connect();
    await client.mailboxOpen('INBOX');
    const uids = await client.search({ seen: false, since: cutoff }, { uid: true });
    const list = Array.isArray(uids) ? uids : [];
    const take = list.slice(-Math.max(1, Math.min(max, list.length)));
    for await (const msg of client.fetch(take, { uid: true, envelope: true, bodyStructure: true, source: true }, { uid: true, maxBytes: 600000 })) {
      const env = msg.envelope || {};
      const from = (Array.isArray(env.from) && env.from[0]) || {};
      const text = await fetchMailText(client, msg);
      const parts = findAttachments(msg.bodyStructure);
      const attachments = [];
      for (const part of parts) {
        try {
          attachments.push(await downloadAttachment(client, msg.uid, part, limitBytes));
        } catch (error) {
          attachments.push({ ...part, data: null, error: String(error?.message || error).slice(0, 200) });
        }
      }
      out.push({
        uid: msg.uid,
        messageId: String(env.messageId || '').trim(),
        subject: String(env.subject || '').trim() || '(no subject)',
        fromEmail: String(from.address || '').trim().toLowerCase(),
        fromName: String(from.name || from.address || '').trim(),
        date: env.date ? new Date(env.date).toISOString() : null,
        text,
        attachments,
      });
    }
    return out;
  } finally {
    await client.logout().catch(() => {});
  }
}

/* -------------------------------- sending -------------------------------- */

/**
 * Send an email over SMTP (nodemailer). Returns { ok, messageId, accepted, rejected }.
 */
export async function sendEmail({ to = '', subject = '', text = '', html = null, replyTo = null } = {}) {
  const cfg = mailConfig();
  if (!cfg.smtpHost || !cfg.user || !cfg.pass) throw new Error('SMTP is not configured — add a mail account on the Mail tab first.');
  const cleanTo = String(to).replace(/^mailto:/i, '').trim();
  if (!cleanTo || !subject || !text) throw new Error('Email needs a recipient, subject and body.');

  const transport = nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.secure || cfg.smtpPort === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    tls: cfg.secure ? { rejectUnauthorized: false } : undefined,
  });
  try {
    const info = await transport.sendMail({
      from: { name: cfg.fromName, address: cfg.from },
      to: cleanTo,
      subject,
      text,
      html: html || undefined,
      replyTo: replyTo || undefined,
    });
    return { ok: true, messageId: info.messageId || '', accepted: [].concat(info.accepted || []), rejected: [].concat(info.rejected || []) };
  } finally {
    transport.close();
  }
}

/* -------------------------------- status --------------------------------- */

export async function mailStatus() {
  const cfg = mailConfig();
  const st = mailState();
  const out = {
    key: `${cfg.imapHost}|${cfg.user}`,
    configured: cfg.configured,
    imapHost: cfg.imapHost,
    imapPort: cfg.imapPort,
    smtpHost: cfg.smtpHost,
    smtpPort: cfg.smtpPort,
    user: cfg.user ? `${cfg.user.slice(0, 3)}***` : '',
    from: cfg.from,
    fromName: cfg.fromName,
    secure: cfg.secure,
    autoReply: cfg.autoReply,
    scanSinceDays: cfg.scanSinceDays,
    inboxUnread: null,
    lastScanAt: st.lastScanAt,
    lastScanCount: st.lastScanCount,
    lastFiled: st.lastFiled,
    lastReplied: st.lastReplied,
    lastNote: st.lastNote,
    lastError: st.lastError,
    connectionError: '',
  };
  if (cfg.configured) {
    try {
      const inbox = await readInbox({ max: 1 });
      out.inboxUnread = inbox.length; // search is 'unread', so this is the unread count in range
    } catch (error) {
      out.connectionError = String(error?.message || error).slice(0, 300);
    }
  }
  return out;
}

export default { mailConfig, isMailConfigured, readInbox, sendEmail, mailStatus, mailState, updateMailState };