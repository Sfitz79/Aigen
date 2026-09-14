/**
 * bots/shared/sendToAiGen.js
 *
 * Single entry point for EVERY AiGen bot. All bots (TikTok, Reddit, YouTube,
 * Twitter/X, Facebook, Instagram, Threads) POST their finds here and AiGen
 * applies the same quality gates (PC-relevant, strict UK/Eire, minScore)
 * before anything lands in the lead store.
 *
 * Usage:
 *   const sendToAiGen = require('../shared/sendToAiGen');
 *   await sendToAiGen({
 *     platform: 'reddit',
 *     externalId: 'abc123',
 *     authorName: 'u/someone',
 *     content: 'Looking for a gaming PC under £800...',
 *     postUrl: 'https://reddit.com/r/buildapc/comments/abc123',
 *     matchedKeywords: ['gaming pc', 'under £'],
 *     groupName: 'r/buildapc',
 *   });
 */
const http = require('node:http');
const https = require('node:https');

// Default to the live Aigen backend. Override per bot with
//   const sendToAiGen = require('./send-to-aigen')(process.env.AIGEN_BASE_URL)
function buildFetch(baseUrl) {
  const base = String(baseUrl || process.env.AIGEN_BASE_URL || 'http://localhost:3000')
    .replace(/\/+$/, '');
  return function post(payload) {
    return new Promise((resolve, reject) => {
      const lib = base.startsWith('https') ? https : http;
      const body = JSON.stringify(payload);
      const req = lib.request(`${base}/api/ingest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'User-Agent': 'AiGen-Bot/1.0 (pctechguyonline.com lead bot)',
        },
      }, (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          try { resolve({ status: res.statusCode, ...JSON.parse(data) }); }
          catch { resolve({ status: res.statusCode, raw: data }); }
        });
      });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
  };
}

const sendToAiGen = (payload) => buildFetch()(payload);

// Dedupe tracker so bots never resend the same post/comment id (memory only;
// the API also dedupes by URL, so this is belt-and-braces).
const seen = new Set();
sendToAiGen.unique = (id) => {
  if (seen.has(id)) return false;
  seen.add(id);
  return true;
};

module.exports = sendToAiGen;
module.exports.default = sendToAiGen;