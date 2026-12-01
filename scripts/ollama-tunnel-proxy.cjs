#!/usr/bin/env node
/*
 * Ollama tunnel auth proxy.
 *
 * WHY THIS EXISTS, measured 2026-10-01: ollama.pctechguyonline.com resolves to the
 * named Cloudflare tunnel, and port 11434 has NO AUTHENTICATION AT ALL. Pointing
 * the tunnel straight at 11434 would publish an unauthenticated, unmetered
 * inference endpoint on the public internet - anyone who guessed the hostname
 * could run models on the Boss's GPU indefinitely.
 *
 * So the tunnel points HERE (11435), not at Ollama. This forwards to 11434 only
 * when the bearer token matches, and only for /api/* paths.
 *
 * The token is NOT in this file and NOT in git. It is read from:
 *   1. AIGEN_OLLAMA_TUNNEL_TOKEN (env)
 *   2. %TEMP%\ollama-tunnel-token.txt
 * The same value must be set on Vercel as OLLAMA_TUNNEL_TOKEN (see llm.js).
 *
 * Fails CLOSED: if no token is configured, every request is refused. A proxy that
 * silently allows traffic when it cannot authenticate is worse than no proxy.
 */
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.OLLAMA_PROXY_PORT || 11435);
const TARGET = '127.0.0.1';
const TARGET_PORT = 11434;
const TOKEN_FILE = path.join(os.tmpdir(), 'ollama-tunnel-token.txt');

function loadToken() {
  if (process.env.AIGEN_OLLAMA_TUNNEL_TOKEN) return process.env.AIGEN_OLLAMA_TUNNEL_TOKEN.trim();
  try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { return ''; }
}

const TOKEN = loadToken();
const GENIE_TOKEN = (process.env.AIGEN_GENIE_TUNNEL_TOKEN || '').trim();
let genieActive = false;
if (!TOKEN) {
  console.error('[ollama-proxy] NO TOKEN CONFIGURED - refusing all traffic (fail closed).');
  console.error(`[ollama-proxy] Write one to: ${TOKEN_FILE}`);
} else {
  console.log(`[ollama-proxy] armed, token sha256=${crypto.createHash('sha256').update(TOKEN).digest('hex').slice(0, 12)}`);
}

function timingSafeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const server = http.createServer((req, res) => {
  if (!TOKEN) {
    res.writeHead(503, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'proxy has no token configured; refusing' }));
  }
  if (!req.url.startsWith('/api/')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'not found' }));
  }
  const auth = String(req.headers.authorization || '');
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const q = req.url.indexOf('?');
  const tokenQ = new URL(req.url, 'http://x').searchParams.get('token') || '';
  const supplied = bearer || req.headers['x-api-key'] || tokenQ;
  const studio = supplied && timingSafeEqual(supplied, TOKEN);
  const genie = !studio && GENIE_TOKEN && bearer && timingSafeEqual(bearer, GENIE_TOKEN);
  if (!studio && !genie) {
    res.writeHead(401, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'unauthorized' }));
  }

  const stripped = q >= 0 ? req.url.slice(0, q) : req.url;
  if (genie && (req.method !== 'POST' || req.url !== '/api/chat')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'not found' }));
  }
  if (genie && genieActive) {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '5' });
    return res.end(JSON.stringify({ error: 'Genie is busy' }));
  }
  if (genie) genieActive = true;
  const up = http.request({ host: TARGET, port: TARGET_PORT, path: stripped, method: req.method, headers: { 'content-type': req.headers['content-type'] || 'application/json' } }, (upRes) => {
    res.writeHead(upRes.statusCode || 502, { 'content-type': 'application/json' });
    upRes.pipe(res);
  });
  res.once('close', () => {
    if (genie) genieActive = false;
    if (!res.writableFinished) up.destroy();
  });
  if (genie) up.setTimeout(35000, () => up.destroy());
  up.on('error', (e) => {
    if (res.destroyed) return;
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: `ollama unreachable: ${e.code || e.message}` }));
  });
  req.pipe(up);
});

server.listen(PORT, '127.0.0.1', () => console.log(`[ollama-proxy] listening on 127.0.0.1:${PORT} -> ${TARGET}:${TARGET_PORT}`));