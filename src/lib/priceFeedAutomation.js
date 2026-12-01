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
    // THE DATE IN THIS FILENAME IS LOAD-BEARING.
    //
    // PcBuilder's importer takes `as_of` from the dd-Mon-yyyy in the FiveTech
    // filename and refuses anything older than seven days. Measured 2026-12-01:
    // the old code reused the newest existing dated workbook as the write target,
    // so every new feed OVERWROTE `… 24-Nov-2026.xlsx` and the filename kept
    // saying 24-Nov. The next import would then reject the fresh file as stale,
    // permanently. The target now carries the incoming feed's own date.
    targetName: (candidate) => {
      const m = /(\d{2}-[A-Za-z]{3}-\d{4})/.exec(safeFilename(candidate));
      const date = m ? m[1] : new Intl.DateTimeFormat('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Europe/London',
      }).format(new Date()).replace(/ /g, '-');
      return `New Fivetech Price List ${date}.xlsx`;
    },
  },
  {
    supplier: 'caseking',
    senderTokens: ['caseking', 'b2b_ftp'],
    fileRe: /^b2b_ftp_price3_new\.csv$/i,
    uniqueRe: /^b2b_ftp_price3_new\.csv$/i,
    // Exact name, not the caller's casing: the importer glob is case-sensitive
    // on Linux.
    targetName: () => 'b2b_ftp_price3_new.csv',
  },
  {
    supplier: 'westcoast',
    senderTokens: ['westcoast', 'westcoat'],
    fileRe: /^pct700stock\.csv$/i,
    uniqueRe: /^PCT700STOCK\.csv$/i,
    targetName: () => 'PCT700STOCK.csv',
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

/**
 * Decide where an incoming feed lands and move every other copy of that feed
 * aside. Exported so the replacement plan can be tested against a real folder
 * without sending an email.
 *
 * PcBuilder requires EXACTLY ONE FiveTech workbook (`New Fivetech Price List
 * *.xlsx`) and exactly one of each CSV, so duplicates are renamed with a suffix
 * that no longer matches the glob. They stay recoverable, nothing is deleted.
 */
export function planFeedTarget({ folder, supplier, candidateFilename }) {
  const rule = RULES.find((r) => r.supplier === supplier);
  if (!rule) throw new Error(`Unknown supplier: ${supplier}`);
  if (!fs.existsSync(folder)) throw new Error(`Price Feed folder not found: ${folder}`);

  const targetName = rule.targetName(candidateFilename);
  const target = path.join(folder, targetName);
  const superseded = [];
  for (const file of fs.readdirSync(folder)) {
    if (!rule.uniqueRe.test(file) || file === targetName) continue;
    const to = `${file}.superseded-${Date.now()}`;
    fs.renameSync(path.join(folder, file), path.join(folder, to));
    superseded.push(to);
  }
  return { target, targetName, superseded };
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
    // SURFACE WHY IT FAILED. execFile's message is only "Command failed: php ..."
    // when the command printed its reason on stdout, which is exactly what
    // artisan does for the freshness guard: "fivetech feed is future-dated or
    // more than seven days old." Dropping stdout left every daily failure looking
    // identical and undiagnosable from /api/price-feeds.
    const stdout = String(error?.stdout || '').trim();
    const stderr = String(error?.stderr || '').trim();
    const detail = (stderr || stdout)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-3)
      .join(' ')
      .slice(0, 400);
    return {
      ok: false,
      command: `${php} artisan prices:ingest-suppliers --write --database`,
      error: detail || String(error?.message || error).slice(0, 600),
      stdout: stdout.slice(-2000),
      stderr: stderr.slice(-2000),
    };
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
        const plan = planFeedTarget({ folder, supplier: rule.supplier, candidateFilename: part.filename });
        const saved = replaceFeedFile(plan.target, part.data);
        replaced.push({ supplier: rule.supplier, from: msg.fromEmail, subject: msg.subject, source: part.source, ...saved, superseded: plan.superseded });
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

  // THE IMPORT IS QUEUED, NOT FIRE-AND-FORGET.
  //
  // Measured 2026-12-01: the message ID was added to `seen` at replacement time,
  // BEFORE the importer ran. A transient failure (Neon unreachable, php timeout,
  // container restarted mid-import) therefore left the new workbook on disk, the
  // expensive trade snapshot untouched, and the email permanently skipped, so the
  // builder would quote last week's supplier costs until the NEXT feed arrived.
  // The guard in the importer that rejects feeds more than seven days old makes
  // that failure mode reachable on purpose, not just by accident.
  //
  // Now a failure leaves `pendingImport` in the state file and the next pass
  // retries the importer without needing the original email. The queue is capped
  // so a permanently stale workbook cannot retry forever.
  let importer = null;
  let catalogue = null;
  let pendingImport = state.pendingImport || null;
  if (replaced.length) {
    pendingImport = {
      folder,
      queuedAt: new Date().toISOString(),
      attempts: Number(pendingImport?.attempts) || 0,
    };
  }

  if (pendingImport) {
    const attempt = (Number(pendingImport.attempts) || 0) + 1;
    try {
      importer = await runBuilderImporter(pendingImport.folder || folder);
    } catch (error) {
      importer = { ok: false, error: String(error?.message || error).slice(0, 250) };
    }
    if (importer?.ok) {
      pendingImport = null;
      try {
        const r = await refreshCatalogueKnowledge();
        catalogue = { ok: r.ok, summary: r.summary || null, error: r.error || null };
        if (!r.ok) errors.push(`Catalogue sync: ${r.error}`);
      } catch (error) {
        errors.push(`Catalogue sync: ${String(error?.message || error).slice(0, 250)}`);
      }
    } else {
      const lastError = String(importer?.error || 'importer failed').slice(0, 250);
      errors.push(`Builder importer: ${lastError}`);
      pendingImport = attempt >= 5
        ? null
        : { ...pendingImport, attempts: attempt, lastError, lastAttemptAt: new Date().toISOString() };
      if (!pendingImport) {
        errors.push('Builder importer: gave up after 5 attempts. Replace the feed file or run prices:ingest-suppliers manually; prices are still on the previous snapshot.');
      }
    }
  }

  const nextState = {
    ...state,
    seen: [...seen].slice(-3000),
    files: { ...(state.files || {}) },
    pendingImport,
    lastRunAt: new Date().toISOString(),
    lastResult: { replaced: replaced.length, importerOk: !!importer?.ok, catalogueOk: !!catalogue?.ok, importPending: !!pendingImport },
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
    pendingImport,
    persisted,
    errors,
    note: replaced.length
      ? `Replaced ${replaced.length} supplier feed file(s), ran the PcBuilder importer${catalogue ? ' and refreshed Aigen catalogue knowledge' : ''}.`
      : pendingImport
        ? `No new feed files; retrying the queued PcBuilder import (attempt ${pendingImport.attempts}).`
        : `Scan complete (${messages.length} unread message(s)); no new supplier feed files.`,
  };
}

/** Evening retailer + Byparr refresh, followed by the Aigen catalogue snapshot. */
export async function runRetailerRefresh() {
  const errors = [];
  let prices = null;
  let catalogue = null;
  let importRetry = null;

  // The morning pass may have replaced a workbook but failed to import it (the
  // seven-day freshness guard, a Neon hiccup, a restart mid-import). That failure
  // is queued in the feed state; this job is the same day's second chance, and it
  // runs before the catalogue snapshot so the evening sync sees fresh trade costs.
  try {
    const feedState = await readFeedState();
    if (feedState.pendingImport) {
      const attempt = (Number(feedState.pendingImport.attempts) || 0) + 1;
      importRetry = await runBuilderImporter(feedState.pendingImport.folder || feedFolder());
      const pendingImport = importRetry.ok || attempt >= 5
        ? null
        : {
            ...feedState.pendingImport,
            attempts: attempt,
            lastError: String(importRetry.error || 'importer failed').slice(0, 250),
            lastAttemptAt: new Date().toISOString(),
          };
      await writeFeedState({ ...feedState, pendingImport, lastRunAt: new Date().toISOString() });
      if (!importRetry.ok) {
        errors.push(`Builder importer retry: ${String(importRetry.error || 'failed').slice(0, 250)}`);
      }
    }
  } catch (error) {
    errors.push(`Builder importer retry: ${String(error?.message || error).slice(0, 250)}`);
  }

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
  const head = notes.slice(0, 2).join('; ').replace(/[.;\s]+$/, '');
  return {
    ok: errors.length === 0,
    products: Number(prices?.products) || 0,
    notes: notes.slice(0, 40),
    catalogue,
    importRetry,
    errors,
    note: `Evening retailer/Byparr refresh: ${Number(prices?.products) || 0} prices written; ${head || 'no source warnings'}.`,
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
    pendingImport: state.pendingImport || null,
    lastRunAt: state.lastRunAt || null,
    lastResult: state.lastResult || null,
    errors: state.errors || [],
  };
}
