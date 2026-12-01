const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const host = process.env.HOST || '::';
const port = parseInt(process.env.PORT || '3000', 10);
const httpsPort = parseInt(process.env.HTTPS_PORT || '3443', 10);

const certDir = path.join(__dirname, '.local', 'certs');
const keyPath = path.join(certDir, 'server.key');
const certPath = path.join(certDir, 'server.crt');

function ensureSelfSignedCert() {
  fs.mkdirSync(certDir, { recursive: true });
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
  }
  const forge = require('node-forge');
  const pki = forge.pki;
  const keys = pki.rsa.generateKeyPair(2048);
  const cert = pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  const now = new Date();
  cert.validity.notBefore = now;
  cert.validity.notAfter = new Date(now.getTime() + 5 * 365 * 24 * 60 * 60 * 1000);
  const attrs = [{ name: 'commonName', value: 'localhost' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true },
    { name: 'keyUsage', keyCertSign: true, digitalSignature: true, keyEncipherment: true },
    { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }] },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const key = pki.privateKeyToPem(keys.privateKey);
  const pem = pki.certificateToPem(cert);
  fs.writeFileSync(keyPath, key);
  fs.writeFileSync(certPath, pem);
  return { key, cert: pem };
}

/**
 * Serve /uploads/* and /generated/* straight off disk, BEFORE Next sees the
 * request.
 *
 * MEASURED 2026-10-11 (this is the "the Boss attached an image and it was
 * refused" bug). Next.js builds a file-tracing snapshot at build time and
 * REWRITES fs.existsSync/readFileSync calls that use statically-resolvable
 * paths to read that snapshot. The split was exact and reproducible:
 *
 *   files present in the build trace snapshot  ->  200
 *   files written AFTER the image was built   ->  404, body "Not found"
 *
 * The 404 came from our own route's not-found branch (that literal string), so
 * the route was running and reporting a file missing that was on disk with the
 * full 395,242 bytes. Verified in the same container: running the route's exact
 * resolution logic under `node -e` returned exists=true for every file the route
 * 404'd. Only Next's rewritten snapshot disagreed.
 *
 * That is why the Boss's images kept being refused: he attached an image, the
 * file saved correctly, and the very next request 404'd - so the Marketing
 * Drafts library showed a placeholder and the publish died.
 *
 * The fix reads the file per request in plain Node, so a file that exists right
 * now is served right now, with no rebuild and no restart. Range is honoured
 * too, which the static handler does not do for video (platforms fetch media
 * with Range and reject a whole-file 200).
 */
const MEDIA_DIRS = new Set(['uploads', 'generated']);
const MEDIA_TYPES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
  '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.m4a': 'audio/mp4', '.pdf': 'application/pdf', '.txt': 'text/plain',
};

function serveMedia(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return false;
  }
  const m = pathname.match(/^\/(uploads|generated)\/(.+)$/);
  if (!m) return false;
  if (!MEDIA_DIRS.has(m[1])) return false;

  // Containment: the resolved path must stay inside the requested media dir.
  const root = path.resolve(process.cwd(), 'public', m[1]);
  const resolved = path.resolve(root, m[2]);
  const rel = path.relative(root, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.writeHead(403, { 'content-type': 'text/plain' });
    res.end('Forbidden');
    return true;
  }

  let stat;
  try {
    stat = fs.statSync(resolved);
    if (!stat.isFile()) throw new Error('not a file');
  } catch {
    // Deliberately NOT a Next-rendered 404: this is the exact branch that made
    // every post-boot upload look like a missing file.
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
    return true;
  }

  const type = MEDIA_TYPES[path.extname(resolved).toLowerCase()] || 'application/octet-stream';
  const range = String(req.headers.range || '');
  const mRange = range.match(/^bytes=(\d*)-(\d*)$/);
  if (mRange) {
    const start = mRange[1] ? parseInt(mRange[1], 10) : 0;
    const end = mRange[2] ? parseInt(mRange[2], 10) : stat.size - 1;
    if (Number.isNaN(start) || start >= stat.size || end < start) {
      res.writeHead(416, { 'content-range': `bytes */${stat.size}` });
      res.end();
      return true;
    }
    res.writeHead(206, {
      'content-type': type,
      'content-length': String(end - start + 1),
      'content-range': `bytes ${start}-${end}/${stat.size}`,
      'accept-ranges': 'bytes',
      'cache-control': 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(resolved, { start, end }).pipe(res);
    return true;
  }

  res.writeHead(200, {
    'content-type': type,
    'content-length': String(stat.size),
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=31536000, immutable',
  });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(resolved).pipe(res);
  return true;
}

async function main() {
  const next = require('next');
  const dev = process.env.NODE_ENV !== 'production';
  const app = next({ dev, hostname: host, port });
  const handleNextRequest = app.getRequestHandler();
  const handle = (req, res) => {
    const pathname = req.url?.split('?', 1)[0];
    if (pathname === '/login' || pathname === '/login/') {
      // The public proxy must fetch current HTML after the origin is rebuilt.
      res.setHeader('Cache-Control', 'private, no-store');
    }
    return handleNextRequest(req, res);
  };
  await app.prepare();

  const httpServer = http.createServer((req, res) => {
    try {
      if (serveMedia(req, res)) return;
    } catch (e) {
      console.error('[media] handler error:', e?.message || e);
      try {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end('Media error');
      } catch {}
      return;
    }
    handle(req, res);
  });
  httpServer.listen(port, host, () => {
    console.log(`Aigen Studio ready at http://localhost:${port}`);
  });

  const autoPilotMs = Math.max(60, parseInt(process.env.AUTO_PILOT_TICK_MINUTES || '2', 10)) * 60000;
  const pilotTimer = setInterval(() => {
    fetch(`http://127.0.0.1:${port}/api/auto-pilot/tick`, { method: 'POST' }).catch(() => {});
  }, autoPilotMs);
  if (pilotTimer.unref) pilotTimer.unref();

  // Workforce engine: runs continuously in the server process (dashboard can be closed).
  // System probe + mode detection (gaming / active / idle) drive which jobs are allowed.
  //
  // MEASURED 2026-10-08: this posted to /api/workforce with NO credentials.
  // /api/workforce is not in PUBLIC_PREFIXES or PUBLIC_PATTERNS in src/proxy.js, so
  // with AUTH_PASSWORD set the auth gate answered 401 on every tick and the whole
  // workforce in this container never ran. The stores only this tick writes had all
  // frozen at the same timestamp ~9.3 days earlier (product-qc, ideas, citations,
  // pcb-*-scout, mail-state) while stores written by other paths kept moving.
  //
  // It now calls /api/cron/workforce with CRON_SECRET: the proxy allowlists that
  // prefix AND the route verifies the secret in code, so the door stays shut. It is
  // also the right endpoint for a timer - due jobs only, under a wall-clock budget,
  // guarded by the busy flag - rather than POST /api/workforce, which force-runs
  // everything. The failure is logged rather than swallowed by a bare .catch().
  const workforceSec = Math.max(15, parseInt(process.env.WORKFORCE_TICK_SECONDS || '60', 10));
  const cronSecret = String(process.env.CRON_SECRET || '').trim();
  const pingWorkforce = () => {
    fetch(`http://127.0.0.1:${port}/api/cron/workforce`, {
      method: 'GET',
      headers: cronSecret ? { authorization: `Bearer ${cronSecret}` } : {},
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}${cronSecret ? '' : ' (CRON_SECRET unset)'}`);
        return r.json().catch(() => ({}));
      })
      .then((j) => console.log('[workforce] heartbeat:', JSON.stringify({ ok: !!j.ok, ran: j.ranJobs, busy: !!j.busy })))
      .catch((e) => console.warn('[workforce] heartbeat failed:', e?.message));
  };
  const workforceTimer = setInterval(pingWorkforce, workforceSec * 1000);
  if (workforceTimer.unref) workforceTimer.unref();
  // First ping shortly after boot, so a restart does not idle until the first tick.
  setTimeout(pingWorkforce, 20000);

  // Analytics cache: refresh overview.json (GSC / GA4 / PageSpeed / FB page) on a
  // schedule so the dashboard shows current numbers without a manual SEO refresh.
  const analyticsMs = Math.max(30, parseInt(process.env.ANALYTICS_REFRESH_MINUTES || '180', 10)) * 60000;
  const analyticsTimer = setInterval(() => {
    fetch(`http://127.0.0.1:${port}/api/seo/overview?days=30`).catch(() => {});
  }, analyticsMs);
  if (analyticsTimer.unref) analyticsTimer.unref();
  // Prime it once shortly after boot so the dashboard is never stale.
  setTimeout(() => { fetch(`http://127.0.0.1:${port}/api/seo/overview?days=30`).catch(() => {}); }, 45000);

  const useHttps = process.env.HTTPS === '1' || process.env.USE_HTTPS === '1' || fs.existsSync(keyPath);
  if (useHttps) {
    const creds = ensureSelfSignedCert();
    const httpsServer = https.createServer({ key: creds.key, cert: creds.cert }, (req, res) => {
      try {
        if (serveMedia(req, res)) return;
      } catch (e) {
        console.error('[media] handler error:', e?.message || e);
        try {
          res.writeHead(500, { 'content-type': 'text/plain' });
          res.end('Media error');
        } catch {}
        return;
      }
      handle(req, res);
    });
    httpsServer.listen(httpsPort, host, () => {
      console.log(`Aigen Studio HTTPS ready at https://localhost:${httpsPort}`);
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
