import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataFile } from './config.js';
import { makeDurable } from './durable.js';

const file = () => dataFile('complaint-alerts.json');
const store = makeDurable({
  key: 'complaint-alerts',
  seed: () => [],
  readLocal: () => {
    try { return JSON.parse(fs.readFileSync(file(), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
  },
  writeLocal: (items) => {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(items, null, 2));
  },
});

export const primeComplaints = () => store.prime();
export const flushComplaints = () => store.flush();
export const readComplaints = () => store.read() || [];

export function complaintMessages(body) {
  const platform = body?.object === 'whatsapp_business_account' ? 'whatsapp'
    : body?.object === 'page' ? 'facebook' : body?.object === 'instagram' ? 'instagram' : '';
  if (!platform) return [];
  const messages = [];
  for (const entry of body.entry || []) {
    for (const event of entry.messaging || []) {
      if (event.message?.is_echo) continue;
      if (event.message?.text) messages.push({ platform, id: event.message.mid, author: event.sender?.id, text: event.message.text });
    }
    for (const change of entry.changes || []) {
      const value = change.value || {};
      if (platform === 'whatsapp') {
        for (const message of value.messages || []) {
          const text = message.text?.body || message.image?.caption || message.video?.caption;
          if (text) messages.push({ platform, id: message.id, author: message.from, text });
        }
      } else if (['feed', 'comments', 'live_comments'].includes(change.field) && value.verb !== 'remove' && value.from?.id !== entry.id) {
        const text = value.message || value.text;
        if (text) messages.push({ platform, id: value.comment_id || value.post_id || value.id, author: value.from?.name || value.from?.id, text });
      }
    }
  }
  return messages;
}

// Call only after the provider signature has been verified.
export function captureComplaints(body) {
  const items = readComplaints();
  let added = 0;
  for (const message of complaintMessages(body)) {
    const keywords = message.text.match(/\b(?:complaints?|refunds?|issues?)\b/gi);
    if (!keywords) continue;
    const identity = `${message.platform}:${message.id || `${message.author || ''}:${message.text}`}`;
    const id = `complaint:${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 24)}`;
    if (items.some((item) => item.id === id)) continue;
    items.unshift({ id, platform: message.platform, author: String(message.author || 'Unknown sender').slice(0, 100), text: message.text.slice(0, 2000), keywords: [...new Set(keywords.map((word) => word.toLowerCase()))], at: new Date().toISOString(), status: 'open' });
    added++;
  }
  if (added) store.write(items);
  return added;
}

export function resolveComplaint(id, resolution = 'done') {
  const items = readComplaints();
  const item = items.find((entry) => entry.id === id);
  if (!item) return { ok: false, error: 'Complaint alert not found.' };
  item.status = resolution === 'skip' ? 'dismissed' : 'resolved';
  item.resolvedAt = new Date().toISOString();
  store.write(items);
  return { ok: true, entry: item };
}
