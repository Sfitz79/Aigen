import { dataFile } from './config.js';
/**
 * junkRules.js - "Ignore similar" rules set from the Owner Portal.
 *
 * When Simon marks an outreach/lead as JUNK, a rule is derived from the post
 * (host + reddit thread id + distinctive snippet tokens) and persisted here.
 * Lead mining (evaluateCandidate) and outreach staging consult the rules so
 * the same thread — or posts from the same source with the same tell-tale
 * wording — are never filed/staged again.
 */

import fs from 'node:fs';
import path from 'node:path';

const RULE_FILE = () => dataFile('junk-rules.json');

export function readJunkRules() {
  try {
    const rules = JSON.parse(fs.readFileSync(RULE_FILE(), 'utf8'));
    return Array.isArray(rules) ? rules : [];
  } catch {
    return [];
  }
}

function writeJunkRules(rules) {
  try {
    fs.mkdirSync(path.dirname(RULE_FILE()), { recursive: true });
    fs.writeFileSync(RULE_FILE(), JSON.stringify(rules, null, 2), 'utf8');
  } catch {}
}

function redditPostId(url = '') {
  const m = String(url).match(/reddit\.com\/r\/[^/]+\/comments\/([a-z0-9]+)/i);
  return m ? m[1] : '';
}

function hostOf(url = '') {
  try {
    return String(new URL(url).hostname || '').replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

export function makeJunkRule({ note = '', url = '', snippet = '', sourceId = '' } = {}) {
  const host = hostOf(url);
  const postId = redditPostId(url);
  const tokens = [...new Set(
    String(snippet || '')
      .toLowerCase()
      .replace(/[£$€]/g, ' ')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 5)
  )].slice(0, 5);
  return {
    id: `junk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    note: String(note || '').slice(0, 200),
    sourceId: sourceId || null,
    url: String(url || '').slice(0, 500),
    host,
    postId,
    tokens,
  };
}

export function addJunkRule(rule) {
  const rules = readJunkRules();
  const exists = rules.some((r) => {
    if (r.host && rule.host && r.host === rule.host && r.postId && rule.postId && r.postId === rule.postId) return true;
    return r.url && rule.url && r.url === rule.url;
  });
  if (!exists) rules.unshift(rule);
  writeJunkRules(rules.slice(0, 200));
  return { ok: true, added: !exists, count: readJunkRules().length };
}

export function removeJunkRule(id) {
  writeJunkRules(readJunkRules().filter((r) => r.id !== id));
  return { ok: true, count: readJunkRules().length };
}

/**
 * Does a candidate lead/post match any junk rule?
 * Matches on: exact URL, the same Reddit thread, or same host PLUS at least one
 * distinctive snippet token (avoid nuking whole domains on a single bad post).
 */
export function matchesJunkRule({ url = '', text = '' } = {}) {
  const rules = readJunkRules();
  if (!rules.length) return null;
  const host = hostOf(url);
  const postId = redditPostId(url);
  const lower = String(text || '').toLowerCase();
  for (const r of rules) {
    if (r.postId && postId && r.postId === postId) return r;
    if (r.url && url && url === r.url) return r;
    if (r.url && url && String(url).startsWith(String(r.url))) return r;
    if (r.host && host && r.host === host && Array.isArray(r.tokens) && r.tokens.length) {
      if (r.tokens.some((t) => lower.includes(t))) return r;
    }
  }
  return null;
}