import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CONFIG } from './config.js';
import { readInboxWithFiles } from './mail.js';
import { readState, writeState } from './store.js';
import { refreshAllPrices } from './suppliers.js';
import { refreshCatalogueKnowledge } from './catalogueKnowledge.js';

const execFileAsync = promisify(execFile);
const STATE_KEY = 'price-feed-state';
const MAX_DOWNLOAD_MS = 60000;

/**
 * SUPPLIER PRICE-FEED AUTOMATION.
 *
 * Deny by default. A message is only considered when BOTH the sender and the
 * filename match one of the rules below (owner: "senderfile"). Attachments and
 * HTTPS file links in the body are both supported. Replacements are atomic:
 * the existing file is copied to .bak, the new bytes are validated, then the
 * temporary file is renamed over the target. A bad download cannot destroy a
 * good feed.
 *
 * After one or more files change, the chain is:
 *   PcBuilder: php artisan prices:ingest-suppliers --write --database
 *   Aigen:     refreshCatalogueKnowledge()
 *
 * The retailer/Byparr evening refresh is a separate function so it can be
 * scheduled independently at 21:00 Europe/London.
 */

const RULES = [
  {
    supplier: 'fivetech',
    senderTokens: ['fivetech'],
    fileRe: /new[ _-]*fivetech[ _-]*price[ _-]*list.*\.xlsx$/i,
    uniqueRe: /^New Fivetech Price List .*\.xlsx$/i,
    canonical: () => `New Fivetech Price List ${new Date().toISOString().slice(0, 10)}.xlsx`,
  },
  {
    supplier: 'caseking',
    senderTokens: ['caseking', 'b2b_ftp'],
    fileRe: /^b2b_ftp_price3_new\.csv$/i,
    uniqueRe: /^b2b_ftp_price3_new\.csv$/i,
    canonical: () => 'b2b_ftp_price3_new.csv',
  },
  {
    supplier: 'westcoast',
    senderTokens: ['westcoast', 'westcoat'],
    fileRe: /^pct700stock\.csv$/i,
    uniqueRe: /^PCT700STOCK\.csv$/i,
    canonical: () => 'PCT700STOCK.csv',
  },
];

function blankState() {
  return { seen: [], files: {}, lastRunAt: null, lastResult: null, errors: [] };
}

async function readFeedState() {
  try {
    const saved = await readState(STATE_KEY);
    return { ...blankState(), ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch {
    return blankState();
  }
}

async function writeFeedState(state) {
  try {
    await writeState(STATE_KEY, state);
    return true;
  } catch (error) {
    return false;
  }
}

function feedFolder() {
  const folder = String(CONFIG.priceFeedFolder || '').trim();
  if (!folder) throw new Error('PRICE_FEED_FOLDER is not set.');
  if (!fs.existsSync(folder)) throw new Error(`Price Feed folder not found: ${folder}`);
  return folder;
}

function safeFilename(name = '') {
  return path.basename(String(name || '')).replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
}

function configuredSenders() {
  return String(CONFIG.priceFeedSenders || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Sender AND rule token must both hit: a correct filename from a stranger is ignored. */
function senderMatches(msg, rule) {
  const tokens = configuredSenders();
  if (!tokens.length) return false;
  const hay = `${msg.fromEmail || ''} ${msg.fromName || ''} ${msg.subject || ''}`.toLowerCase();
  return tokens.some((t) => hay.includes(t)) && rule.senderTokens.some((t) => hay.includes(t));
}

function ruleForFilename(filename) {
  const name = safeFilename(filename);
  return RULES.find((r) => r.fileRe.test(name)) || null;
}

function extractFileLinks(text = '') {
  const domains = String(CONFIG.priceFeedLinkDomains || '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const match of String(text).matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const raw = match[0].replace(/[),.;]+$/, '');
    let url;
    try { url = new URL(raw); } catch { continue; }
    const ext = path.extname(url.pathname).toLowerCase();
    if (!['.csv', '.xlsx'].includes(ext)) continue;
    if (domains.length && !domains.some((d) => url.hostname.toLowerCase() === d || url.hostname.toLowerCase().endsWith(`.${d}`))) continue;
    let filename;
    try { filename = decodeURIComponent(path.basename(url.pathname)); } catch { filename = path.basename(url.pathname); }
    if (!seen.has(raw)) {
      seen.add(raw);
      out.push({ url: raw, filename: safeFilename(filename), source: 'link' });
    }
  }
  return out;
}

async function downloadFileLink(item, maxBytes) {
  const res = await fetch(item.url, { signal: AbortSignal.timeout(MAX_DOWNLOAD_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const declared = Number(res.headers.get('content-length')) || 0;
  if (declared > maxBytes) throw new Error(`declared size ${declared} exceeds ${maxBytes} bytes`);
  const data = Buffer.from(await res.arrayBuffer());
  if (!data.length || data.length > maxBytes) throw new Error(`downloaded size ${data.length} is empty or exceeds ${maxBytes} bytes`);
  return { ...item, data, contentType: res.headers.get('content-type') || '' };
}

function validateBytes(buf, filename) {
  if (!Buffer.isBuffer(buf) || buf.length < 64) return 'file is empty or too small';
  const ext = path.extname(safeFilename(filename)).toLowerCase();
  if (ext === '.xlsx' && !(buf[0] === 0x50 && buf[1] === 0x4b)) return 'XLSX is not a valid workbook archive';
  const head = buf.subarray(0, 256).toString('utf8').toLowerCase();
  if (/<!doctype html|<html|permission denied|sign in to your account/.test(head)) return `download looks like a web page, not a ${ext} feed`;
  return null;
}

function targetPathFor(rule, folder, candidateFilename) {
  const matches = fs.readdirSync(folder).filter((f) => rule.uniqueRe.test(f));
  if (!matches.length) return path.join(folder, rule.canonical(candidateFilename));
  matches.sort((a, b) => fs.statSync(path.join(folder, b)).mtimeMs - fs.statSync(path.join(folder, a)).mtimeMs);
  return path.join(folder, matches[0]);
}

/**
 * PcBuilder's importer requires EXACTLY ONE dated FiveTech workbook. Older
 * dated copies are moved aside with a suffix that no longer matches the glob,
 * so they remain recoverable instead of being silently deleted.
 */
function supersedeExtraFeeds(rule, folder, keepPath) {
  const keepName = path.basename(keepPath);
  const moved = [];
  for (const file of fs.readdirSync(folder)) {
    if (!rule.uniqueRe.test(file) || file === keepName) continue;
    const from = path.join(folder, file);
    const to = path.join(folder, `${file}.superseded-${Date.now()}`);
    fs.renameSync(from, to);
    moved.push(path.basename(to));
  }
  return moved;
}

function replaceFeedFile(target, data) {
  const dir = path.dirname(target);
  const backup = `${target}.bak`;
  const hadPrevious = fs.existsSync(target);
  if (hadPrevious) fs.copyFileSync(target, backup);
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, data);
    const invalid = validateBytes(data, path.basename(target));
    if (invalid) throw new Error(invalid);
    fs.renameSync(tmp, target);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
  return {
    path: target,
    previousBackedUp: hadPrevious,
    backup: hadPrevious ? backup : null,
    bytes: data.length,
    sha256: crypto.createHash('sha256').update(data).digest('hex').slice(0, 16),
  };
}

async function runBuilderImporter(folder) {
  const projectDir = String(CONFIG.pcBuilderProjectDir || '').trim();
  if (!projectDir || !fs.existsSync(projectDir)) throw new Error(`PcBuilder project not found: ${projectDir || '(not set)'}`);
  const php = String(CONFIG.pcBuilderPhp || 'php').trim() || 'php';
  const env = String(CONFIG.pcBuilderArtisanEnv || '').trim();
  const args = ['artisan'];
  if (env) args.push(`--env=${env}`);
  args.push('prices:ingest-suppliers', `--directory=${folder}`, '--write', '--database');
  try {
    const { stdout, stderr } = await execFileAsync(php, args, {
      cwd: projectDir,
      timeout: 10 * 60 * 1000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, command: `${php} artisan prices:ingest-suppliers --write --database`, stdout: String(stdout || '').slice(-4000), stderr: String(stderr || '').slice(-2000) };
  } catch (error) {
    return { ok: false, command: `${php} artisan prices:ingest-suppliers --write --database`, error: String(error?.message || error).slice(0, 600), stdout: String(error?.stdout || '').slice(-2000), stderr: String(error?.stderr || '').slice(-2000) };
  }
}

/**
 * One daily supply pass. Safe to call repeatedly: seen message IDs make it
 * idempotent. dryRun reports what WOULD be replaced without writing anything.
 */
export async function runPriceFeedPass({ force = false, dryRun = false } = {}) {
  const errors = [];
  let folder;
  try {
    folder = feedFolder();
  } catch (error) {
    return { ok: false, status: 'error', error: String(error?.message || error), note: 'Price-feed pass could not start.' };
  }

  const state = await readFeedState();
  const maxBytes = Math.max(1, Number(CONFIG.priceFeedMaxBytes) || 104857600);
  let messages = [];
  try {
    messages = await readInboxWithFiles({ max: 60, sinceDays: Number(CONFIG.priceFeedScanDays) || 2, maxBytes });
  } catch (error) {
    const message = String(error?.message || error).slice(0, 300);
    errors.push(`Mailbox: ${message}`);
    await writeFeedState({ ...state, lastRunAt: new Date().toISOString(), errors });
    return { ok: false, status: 'error', scanned: 0, errors, note: `Price-feed scan failed: ${message}` };
  }

  const replaced = [];
  const candidates = [];
  const skipped = [];
  const handled = [];
  const seen = new Set(Array.isArray(state.seen) ? state.seen : []);

  for (const msg of messages) {
    const key = msg.messageId || `uid:${msg.uid}`;
    if (!force && seen.has(key)) {
      skipped.push(`${msg.subject}: already processed`);
      continue;
    }

    const parts = [];
    for (const att of msg.attachments || []) {
      if (att.tooLarge || att.error || !att.data) {
        skipped.push(`${att.filename}: ${att.error || 'too large'}`);
        continue;
      }
      parts.push({ ...att, source: 'attachment' });
    }
    for (const link of extractFileLinks(msg.text)) {
      try {
        parts.push(await downloadFileLink(link, maxBytes));
      } catch (error) {
        skipped.push(`${link.filename}: link download failed (${String(error?.message || error).slice(0, 100)})`);
      }
    }

    let accepted = 0;
    for (const part of parts) {
      const rule = ruleForFilename(part.filename);
      if (!rule) continue;
      if (!senderMatches(msg, rule)) {
        skipped.push(`${part.filename}: sender "${msg.fromEmail}" is not allowed for ${rule.supplier}`);
        continue;
      }
      accepted += 1;
      if (dryRun) {
        candidates.push({ supplier: rule.supplier, filename: safeFilename(part.filename), from: msg.fromEmail, subject: msg.subject, source: part.source });
        continue;
      }
      try {
        const target = targetPathFor(rule, folder, safeFilename(part.filename));
        const superseded = supersedeExtraFeeds(rule, folder, target);
        const saved = replaceFeedFile(target, part.data);
        replaced.push({ supplier: rule.supplier, from: msg.fromEmail, subject: msg.subject, source: part.source, ...saved, superseded });
        seen.add(key);
      } catch (error) {
        errors.push(`${rule.supplier}: ${String(error?.message || error).slice(0, 250)}`);
      }
    }
    if (accepted && !dryRun) handled.push(key);
  }

  if (dryRun) {
    return {
      ok: true,
      status: 'dry-run',
      scanned: messages.length,
      candidates,
      skipped,
      errors,
      note: candidates.length
        ? `Dry run found ${candidates.length} supplier feed file(s) ready to replace.`
        : `Dry run scanned ${messages.length} unread message(s); no matching supplier feed files.`,
    };
  }

  let importer = null;
  let catalogue = null;
  if (replaced.length) {
    try {
      importer = await runBuilderImporter(folder);
      if (!importer.ok) errors.push(`Builder importer: ${importer.error}`);
    } catch (error) {
      errors.push(`Builder importer: ${String(error?.message || error).slice(0, 250)}`);
    }
    try {
      const r = await refreshCatalogueKnowledge();
      catalogue = { ok: r.ok, summary: r.summary || null, error: r.error || null };
      if (!r.ok) errors.push(`Catalogue sync: ${r.error}`);
    } catch (error) {
      errors.push(`Catalogue sync: ${String(error?.message || error).slice(0, 250)}`);
    }
  }

  const nextState = {
    ...state,
    seen: [...seen].slice(-3000),
    files: { ...(state.files || {}) },
    lastRunAt: new Date().toISOString(),
    lastResult: { replaced: replaced.length, importerOk: !!importer?.ok, catalogueOk: !!catalogue?.ok },
    errors,
  };
  for (const item of replaced) {
    nextState.files[item.supplier] = { path: item.path, bytes: item.bytes, sha256: item.sha256, replacedAt: new Date().toISOString(), from: item.from };
  }
  const persisted = await writeFeedState(nextState);

  return {
    ok: errors.length === 0,
    status: errors.length ? 'partial' : 'ok',
    scanned: messages.length,
    matched: handled.length,
    replaced,
    skipped: skipped.slice(0, 40),
    importer,
    catalogue,
    persisted,
    errors,
    note: replaced.length
      ? `Replaced ${replaced.length} supplier feed file(s), ran the PcBuilder importer${catalogue ? ' and refreshed Aigen catalogue knowledge' : ''}.`
      : `Scan complete (${messages.length} unread message(s)); no new supplier feed files.`,
  };
}

/** Evening retailer + Byparr refresh, followed by the Aigen catalogue snapshot. */
export async function runRetailerRefresh() {
  const errors = [];
  let prices = null;
  let catalogue = null;
  try {
    prices = await refreshAllPrices({ sources: ['retailers', 'pcpp-live'] });
  } catch (error) {
    errors.push(`Price refresh: ${String(error?.message || error).slice(0, 300)}`);
  }
  try {
    const r = await refreshCatalogueKnowledge();
    catalogue = { ok: r.ok, summary: r.summary || null, error: r.error || null };
    if (!r.ok) errors.push(`Catalogue sync: ${r.error}`);
  } catch (error) {
    errors.push(`Catalogue sync: ${String(error?.message || error).slice(0, 250)}`);
  }
  const notes = [...(prices?.notes || []), ...errors];
  return {
    ok: errors.length === 0,
    products: Number(prices?.products) || 0,
    notes: notes.slice(0, 40),
    catalogue,
    errors,
    note: `Evening retailer/Byparr refresh: ${Number(prices?.products) || 0} prices written; ${notes.length ? notes.slice(0, 2).join('; ') : 'no source warnings'}.`,
  };
}

export async function priceFeedStatus() {
  const state = await readFeedState();
  let folderExists = false;
  try { folderExists = !!feedFolder(); } catch {}
  return {
    configured: folderExists,
    folder: String(CONFIG.priceFeedFolder || ''),
    senders: configuredSenders(),
    scanDays: Number(CONFIG.priceFeedScanDays) || 2,
    hour: Number(CONFIG.retailerRefreshHour) || 21,
    timezone: String(CONFIG.retailerRefreshTimezone || 'Europe/London'),
    byparrDefault: String(CONFIG.byparrUrl || ''),
    seen: (state.seen || []).length,
    files: state.files || {},
    lastRunAt: state.lastRunAt || null,
    lastResult: state.lastResult || null,
    errors: state.errors || [],
  };
}
