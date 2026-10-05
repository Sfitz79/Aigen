#!/usr/bin/env node
/*
 * ComfyUI tunnel auth proxy.
 *
 * WHY THIS EXISTS, and why it is a SEPARATE file rather than a flag on the Ollama
 * one. Port 8188 runs ComfyUI: it accepts arbitrary workflow JSON, queues GPU jobs
 * and writes files to disk. Published without a gate it is an open GPU - anyone
 * could spend hours of the Boss's VRAM, fill the disk, and read back generated
 * assets. That is a worse exposure than Ollama's, because ComfyUI can also READ
 * and WRITE on the host, not just burn compute.
 *
 * So the tunnel points HERE (8189), never at 8188. This forwards only when the
 * bearer token matches, and only for the specific ComfyUI paths the studio uses.
 *
 * Path allowlist is deliberate and narrow. ComfyUI's UI and WebSocket live under
 * /, and /prompt, /view, /history, /upload/image are the endpoints a workflow needs.
 * Anything else is refused rather than proxied, so a new ComfyUI route cannot
 * silently become public.
 *
 * Token is NOT in this file and NOT in git:
 *   1. AIGEN_COMFY_TUNNEL_TOKEN (env)
 *   2. %TEMP%\comfy-tunnel-token.txt
 * The same value must be set on the app side as COMFYUI_URL_USER.
 *
 * FAILS CLOSED. With no token configured every request is refused: a proxy that
 * allows traffic when it cannot authenticate is worse than no proxy at all.
 */
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.COMFY_PROXY_PORT || 8189);
const TARGET = '127.0.0.1';
const TARGET_PORT = Number(process.env.COMFY_TARGET_PORT || 8188);
const TOKEN_FILE = path.join(os.tmpdir(), 'comfy-tunnel-token.txt');

// Only what a workflow actually needs. Anything else is refused.
const ALLOWED_EXACT = new Set([
  '/prompt',
  '/history',
  '/view',
  '/interrupt',
  '/free',
  '/queue',
  '/system_stats',
  '/object_info',
  '/embeddings',
  '/models',
]);
const ALLOWED_PREFIX = ['/upload/image', '/upload/mask'];

function loadToken() {
  if (process.env.AIGEN_COMFY_TUNNEL_TOKEN) return process.env.AIGEN_COMFY_TUNNEL_TOKEN.trim();
  try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { return ''; }
}

const TOKEN = loadToken();
if (!TOKEN) {
  console.error('[comfy-proxy] NO TOKEN CONFIGURED - refusing all traffic (fail closed).');
  console.error(`[comfy-proxy] Write one to: ${TOKEN_FILE}`);
} else {
  console.log(`[comfy-proxy] armed, token sha256=${crypto.createHash('sha256').update(TOKEN).digest('hex').slice(0, 12)}`);
}

function timingSafeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function pathAllowed(pathname) {
  if (ALLOWED_EXACT.has(pathname)) return true;
  return ALLOWED_PREFIX.some((p) => pathname.startsWith(p));
}

const server = http.createServer((req, res) => {
  if (!TOKEN) {
    res.writeHead(503, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'proxy has no token configured; refusing' }));
  }

  const q = req.url.indexOf('?');
  const stripped = q >= 0 ? req.url.slice(0, q) : req.url;
  if (!pathAllowed(stripped)) {
    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: `path not allowed: ${stripped}` }));
  }

  const auth = String(req.headers.authorization || '');
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  let tokenQ = '';
  try { tokenQ = new URL(req.url, 'http://x').searchParams.get('token') || ''; } catch { /* malformed */ }
  const supplied = bearer || req.headers['x-api-key'] || tokenQ;
  if (!supplied || !timingSafeEqual(supplied, TOKEN)) {
    res.writeHead(401, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'unauthorized' }));
  }

  const headers = { 'content-type': req.headers['content-type'] || 'application/json' };
  if (req.headers['content-length']) headers['content-length'] = req.headers['content-length'];

  const up = http.request(
    { host: TARGET, port: TARGET_PORT, path: req.url, method: req.method, headers },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, {
        'content-type': upRes.headers['content-type'] || 'application/json',
      });
      upRes.pipe(res);
    }
  );
  up.on('error', (e) => {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: `comfyui unreachable: ${e.code || e.message}` }));
  });
  req.pipe(up);
});

server.listen(PORT, '127.0.0.1', () =>
  console.log(`[comfy-proxy] listening on 127.0.0.1:${PORT} -> ${TARGET}:${TARGET_PORT}`)
);
