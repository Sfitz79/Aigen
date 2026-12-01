// Shared read-only classifier for runtime outreach and offline integrity checks.
import { classifySolicitation } from './leadReplies.js';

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
    ['[data-ogsb]', 'Outlook theme CSS scrape - not a lead'],
    ['[data-ogsc]', 'Outlook theme CSS scrape - not a lead'],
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

