import fs from 'node:fs';
import path from 'node:path';
import { csvEscape } from './catalog.js';
import { isUkLead, isPcLead } from './pcIntent.js';

/*
 * Customer PII. Was at public/leads/leads.csv.
 *
 * Measured 2026-10-01: proxy() was written specifically to gate this file (it
 * is deliberately excluded from ASSET_PATH), yet /leads/leads.csv still served
 * 200 unauthenticated. Cause: files under public/ are served by Vercel's CDN
 * BEFORE the compute layer runs, so x-vercel-cache:HIT and proxy never sees the
 * request. No proxy matcher can fix that - the file has to leave public/.
 *
 * It now lives outside public/, so it is served through the function like any
 * other data file and the auth gate applies. Kept in git (only the working
 * history is PII-bearing) so it is bundled into the deployment - an ignored
 * file would not be traced into the function and this would read as empty again.
 */
const LEAD_FILE = path.join(process.cwd(), 'src', 'data', 'leads.csv');
export const LEAD_HEADER = ['date', 'platform', 'source', 'lead_name', 'url', 'group_id', 'group_name', 'message_snippet', 'status', 'phone', 'followup', 'score'];

const OLD_HEADER = ['date', 'platform', 'source', 'lead_name', 'url', 'group_id', 'group_name', 'message_snippet', 'status'];

// Strip any UTF-8 BOM that a Windows editor / PS5.1 Set-Content may have
// prepended to the first line. A BOM previously broke the exact header match
// and appendLead wiped the whole file — this is a hard guard against that.
function normaliseRowsText(text) {
  if (text.charCodeAt(0) === 0xFEFF) return text.slice(1);
  return text;
}

function ensureHeader() {
  if (!fs.existsSync(LEAD_FILE)) return;
  let text = normaliseRowsText(fs.readFileSync(LEAD_FILE, 'utf8'));
  let rows = text.split(/\r?\n/).filter(Boolean).map((r) => r.replace(/^\uFEFF/, ''));
  if (rows[0] === LEAD_HEADER.join(',')) {
    // Self-heal a BOM that some editor / PS5.1 writer prepended.
    if (text !== rows.join('\r\n') + '\r\n') {
      fs.writeFileSync(LEAD_FILE, rows.join('\r\n') + '\r\n', 'utf8');
    }
    return;
  }
  if (rows[0] === OLD_HEADER.join(',')) {
    rows[0] = LEAD_HEADER.join(',');
    rows = rows.map((r, i) => (i === 0 ? rows[0] : r + ',,,'));
    fs.writeFileSync(LEAD_FILE, rows.join('\r\n') + '\r\n', 'utf8');
  }
}

export function readLeads() {
  ensureHeader();
  if (!fs.existsSync(LEAD_FILE)) return { leads: [], count: 0 };
  const rows = normaliseRowsText(fs.readFileSync(LEAD_FILE, 'utf8'))
    .split(/\r?\n/)
    .filter(Boolean)
    .map((r) => r.replace(/^\uFEFF/, ''));
  if (rows[0] !== LEAD_HEADER.join(',')) return { leads: [], count: 0 };
  return { leads: rows.slice(1), count: rows.length - 1 };
}

const TAG_RULES = [
  { tag: 'budget', re: /(£|\$|budget|price range|under \d|afford|cost|bargain|deal|discount)/i, points: 20 },
  { tag: 'urgent', re: /(asap|this week|tomorrow|urgent|need (it|one|a pc) (soon|now)|asap|quickly|sooner|right now)/i, points: 20 },
  { tag: 'specific-part', re: /\b(rtx|rx|gtx|ryzen|core i\d|threadripper|4070|4080|4090|5070|5080|5090|7800x3d|9800x3d|ddr5|ssd|144hz|240hz|oled|4k)\b/i, points: 25 },
  { tag: 'buying-intent', re: /(looking (for|to)|want(?:s|ing)? to (buy|build|get|upgrade)|thinking of|considering|recommend|help me|build me|first (gaming )?pc|new (gaming )?pc|upgrade (my|to)|buying|switch)/i, points: 25 },
  { tag: 'question', re: /\?$|(worth it|good |best |compare|worth)/i, points: 10 },
  { tag: 'detailed', re: null, points: 10 },
];

export function scoreLead({ messageSnippet = '', leadName = '', groupName = '' } = {}) {
  const text = `${messageSnippet} ${leadName} ${groupName}`;
  const tags = [];
  let score = 10;
  for (const rule of TAG_RULES) {
    if (rule.tag === 'detailed') {
      if (String(messageSnippet).trim().length >= 120) { tags.push('detailed'); score += rule.points; }
    } else if (rule.re && rule.re.test(text)) {
      tags.push(rule.tag);
      score += rule.points;
    }
  }
  return { score: Math.min(100, score), tags };
}

function splitLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++; }
      else q = !q;
    } else if (c === ',' && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

export function parseLeadRow(line) {
  const v = splitLine(line);
  const get = (i) => (v[i] ?? '').trim();
  return {
    date: get(0),
    platform: get(1),
    source: get(2),
    leadName: get(3),
    url: get(4),
    groupId: get(5),
    groupName: get(6),
    messageSnippet: get(7),
    status: get(8) || 'new',
    phone: get(9),
    followup: get(10),
    score: get(11) ? Number(get(11)) : null,
  };
}

/**
 * Collapse CR/LF to a single space BEFORE a snippet is written to the CSV.
 * Embedded newlines inside a quoted field make the file multi-line — readLeads
 * splits on lines, so a multi-line row corrupts parses, breaks dedupe and
 * leaves orphan fragments if the row is ever removed. Every snippet we store
 * is single-line so the store stays an exact N-row CSV.
 */
export function sanitizeSnippet(s) {
  return String(s || '').replace(/\r\n|[\r\n]/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

export function appendLead(lead) {
  if (!lead || (!lead.leadName && !lead.groupName && !lead.url && !lead.messageSnippet)) {
    return { ok: false, error: 'A lead with a name, group, URL or message is required.' };
  }
  const ukCheck = isUkLead(lead);
  if (!ukCheck.uk) {
    return { ok: false, error: `Not a UK/Eire lead — ${ukCheck.reason}`, uk: false };
  }
  // Auto junk quality gate at filing: any lead that fails the PC-relevance gate
  // (NON_PC_SIGNALS override wins) is filed with status 'junk' so it is
  // visible, excluded from hot/follow-up/staging, and never drafted — but can
  // be restored manually if the gate was wrong (false positive). The row is
  // still deduped the normal way; only the status differs.
  const pcCheck = isPcLead(lead);
  if (!pcCheck) {
    lead = { ...lead, status: 'junk' };
  }
  ensureHeader();
  const now = new Date();
  const scored = scoreLead(lead);
  const row = [
    now.toISOString().slice(0, 10),
    lead.platform || 'facebook',
    lead.source || 'group-search',
    lead.leadName || '',
    lead.url || '',
    lead.groupId || '',
    lead.groupName || '',
    sanitizeSnippet(lead.messageSnippet).slice(0, 300),
    lead.status || 'new',
    lead.phone || '',
    lead.followup || '',
    lead.score != null ? lead.score : scored.score,
  ];
  fs.mkdirSync(path.dirname(LEAD_FILE), { recursive: true });
  const line = row.map(csvEscape).join(',');
  let rows = [];
  if (fs.existsSync(LEAD_FILE)) {
    const text = normaliseRowsText(fs.readFileSync(LEAD_FILE, 'utf8'));
    rows = text.split(/\r?\n/).filter(Boolean).map((r) => r.replace(/^\uFEFF/, ''));
    if (rows[0] !== LEAD_HEADER.join(',')) {
      // Never discard stored leads on a header mismatch (BOM-old-header drift).
      if (rows.length > 0 && rows[0].includes('date') && rows[0].includes('message_snippet')) {
        rows[0] = LEAD_HEADER.join(',');
      } else {
        rows = [LEAD_HEADER.join(',')];
      }
    }
  }
  if (rows.length === 0) rows.push(LEAD_HEADER.join(','));
  const key = (part) => String(part || '').replace(/^"|"$/g, '');
  const dedupeKey = lead.url ? `u:${lead.url.toLowerCase()}` : `g:${lead.groupId || ''}|${lead.leadName || ''}|${lead.messageSnippet || ''}`.toLowerCase();
  const duplicate = rows.slice(1).some((r) => {
    const vals = splitLine(r);
    const url = key(vals[4]);
    const n = key(vals[3]);
    const s = key(vals[7]);
    if (lead.url) return url === key(lead.url);
    return `${key(vals[5])}|${n}|${s}`.toLowerCase() === `${key(lead.groupId)}|${key(lead.leadName)}|${key(lead.messageSnippet)}`.toLowerCase();
  });
  if (!duplicate) rows.push(line);
  fs.writeFileSync(LEAD_FILE, rows.join('\r\n') + '\r\n', 'utf8');
  return { ok: true, added: !duplicate, count: rows.length - 1, score: scored.score, tags: scored.tags, junk: (lead.status === 'junk') };
}

export function updateLead(rowIdx, patch) {
  ensureHeader();
  const rows = readLeads();
  if (rowIdx < 0 || rowIdx >= rows.leads.length) return { ok: false, error: 'Lead not found.' };
  const cur = parseLeadRow(rows.leads[rowIdx]);
  const next = { ...cur, ...patch };
  if (next.messageSnippet) next.messageSnippet = sanitizeSnippet(next.messageSnippet);
  const vals = [
    next.date,
    next.platform,
    next.source,
    next.leadName,
    next.url,
    next.groupId,
    next.groupName,
    next.messageSnippet,
    next.status || 'new',
    next.phone || '',
    next.followup || '',
    next.score != null ? next.score : scoreLead(next).score,
  ];
  const lines = normaliseRowsText(fs.readFileSync(LEAD_FILE, 'utf8')).split(/\r?\n/).filter(Boolean).map((r) => r.replace(/^\uFEFF/, ''));
  lines[rowIdx + 1] = vals.map(csvEscape).join(',');
  fs.writeFileSync(LEAD_FILE, lines.join('\r\n') + '\r\n', 'utf8');
  return { ok: true };
}

/**
 * The captured leads as OBJECTS, not raw CSV lines.
 *
 * readLeads().leads returns unparsed CSV strings, which is the right shape for
 * rewriting the file and the wrong shape for anything that renders or aggregates a
 * lead. This exposes the parsed form that leadsSummary() already uses internally.
 *
 * Added 2026-10-08: /api/crm needed to fall back to this pipeline when crm.json is
 * empty, and feeding it raw CSV lines would have rendered a wall of commas in the
 * CRM panel - which would have been a different wrong answer, not a right one.
 */
export function readParsedLeads() {
  return readLeads().leads.map(parseLeadRow);
}

export function leadsSummary() {
  const rows = readLeads().leads.map(parseLeadRow);
  const byStatus = rows.reduce((a, l) => ({ ...a, [l.status]: (a[l.status] || 0) + 1 }), {});
  const ACTIVE = new Set(['new', 'contacted', 'quoted', 'follow_up', 'followup']);
  const active = rows.filter((l) => ACTIVE.has(l.status));
  const now = Date.now();
  const dueFollowups = rows.filter((l) => l.status === 'junk' ? false : (l.followup && new Date(l.followup).getTime() <= now && l.status !== 'won' && l.status !== 'lost' && l.status !== 'closed'));
  return {
    total: rows.length,
    junk: byStatus.junk || 0,
    byStatus,
    dueFollowups: dueFollowups.map((l) => ({ ...l, followupDue: true })),
    hotLeads: active.filter((l) => (l.score || 0) >= 60).length,
  };
}
