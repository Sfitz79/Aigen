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

async function main() {
  const next = require('next');
  const dev = process.env.NODE_ENV !== 'production';
  const app = next({ dev, hostname: host, port });
  const handle = app.getRequestHandler();
  await app.prepare();

  const httpServer = http.createServer(handle);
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
  const workforceSec = Math.max(15, parseInt(process.env.WORKFORCE_TICK_SECONDS || '60', 10));
  const workforceTimer = setInterval(() => {
    fetch(`http://127.0.0.1:${port}/api/workforce`, { method: 'POST' }).catch(() => {});
  }, workforceSec * 1000);
  if (workforceTimer.unref) workforceTimer.unref();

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
    const httpsServer = https.createServer({ key: creds.key, cert: creds.cert }, handle);
    httpsServer.listen(httpsPort, host, () => {
      console.log(`Aigen Studio HTTPS ready at https://localhost:${httpsPort}`);
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
