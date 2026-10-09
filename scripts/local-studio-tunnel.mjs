/**
 * Keeps a public URL pointed at the locally-running studio, with no DNS changes,
 * no GoDaddy access and no Cloudflare account changes.
 *
 * WHY THIS EXISTS. The Boss runs aigen as the Docker container aigen_app on
 * localhost:3000, and wants aigen.pctechguy.app to be a PROXY to that, not an
 * independent Vercel copy. Two independent copies is what produced the stale
 * dashboard: the public host served whatever was deployed while the Boss worked
 * against localhost.
 *
 * The blocker, measured 2026-10-06: a named Cloudflare Tunnel only serves
 * hostnames whose DNS is Cloudflare-managed AND proxied. pctechguy.app is not in
 * the Cloudflare account at all and sits on ns1/ns2.vercel-dns.com, so it cannot
 * CNAME to a cfargotunnel.com target. Changing that means moving a whole second
 * domain at the registrar, which needs a GoDaddy login the agent does not have.
 *
 * This script sidesteps that entirely using a QUICK TUNNEL
 * (cloudflared tunnel --url), which needs no account, no domain and no DNS. The
 * hostname is random and changes on every restart, so the URL is written to a
 * file that the proxy publisher can pick up.
 *
 * WHAT IT DOES, IN ORDER:
 *   1. kills any previous quick tunnel for this port
 *   2. starts a new one and waits for it to report its hostname
 *   3. writes the hostname to runtime/local-studio-url.txt
 *   4. prints the URL so a human or a wrapper can use it
 *
 * It does NOT touch the named aigen-studio tunnel, ngrok, or any other service.
 */
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.LOCAL_STUDIO_PORT || 3000);
const CLOUDFLARED = process.env.CLOUDFLARED_BIN || 'C:/Program Files (x86)/cloudflared/cloudflared.exe';
const OUT = path.resolve('runtime/local-studio-url.txt');
const LOG = path.resolve('runtime/local-studio-tunnel.log');

fs.mkdirSync(path.dirname(OUT), { recursive: true });

// A quick tunnel refuses to start when a config.yml is present in the .cloudflared
// directory, and this machine has one (the named aigen-studio tunnel). Point HOME
// somewhere empty so the quick tunnel does not pick it up - that is what makes this
// work at all alongside the named tunnel.
const CLEAN_HOME = path.resolve('runtime/.cloudflared-quick');
fs.mkdirSync(CLEAN_HOME, { recursive: true });

function killPrevious() {
  try {
    const out = execSync('wmic process where "name=\'cloudflared.exe\'" get ProcessId,CommandLine /format:csv', { encoding: 'utf8' });
    for (const line of out.split(/\r?\n/)) {
      if (!/--url/i.test(line)) continue;
      if (!new RegExp(`localhost:${PORT}\\b`).test(line)) continue;
      const pid = (line.match(/,(\d+)$/) || [])[1];
      if (!pid) continue;
      try { execSync(`taskkill /PID ${pid} /F`, { stdio: 'ignore' }); console.log(`stopped previous quick tunnel pid ${pid}`); } catch { /* already gone */ }
    }
  } catch { /* wmic unavailable - fall through to the port check below */ }
}

killPrevious();

const logStream = fs.openSync(LOG, 'a');
const proc = spawn(CLOUDFLARED, ['tunnel', '--url', `http://localhost:${PORT}`, '--output', 'json'], {
  env: { ...process.env, HOME: CLEAN_HOME, USERPROFILE: CLEAN_HOME },
  stdio: ['ignore', logStream, logStream],
  detached: true,
});
proc.unref();

const hostname = await new Promise((resolve, reject) => {
  const deadline = Date.now() + 60000;
  const timer = setInterval(() => {
    try {
      const raw = fs.readFileSync(LOG, 'utf8');
      const m = raw.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m) { clearInterval(timer); resolve(m[0]); return; }
    } catch { /* not written yet */ }
    if (Date.now() > deadline) { clearInterval(timer); reject(new Error('tunnel did not report a hostname within 60s')); }
  }, 1000);
});

fs.writeFileSync(OUT, `${hostname}\n`, 'utf8');
console.log(`local studio published at ${hostname}`);
console.log(`hostname written to ${OUT}`);

/*
 * SELF-PUBLISHING IS DISABLED - RETIRED 2026-10-07 AFTER IT BROKE PRODUCTION.
 *
 * This block used to write the new random hostname into the Vercel production env
 * var and redeploy. That is exactly how aigen.pctechguy.app went down: a quick
 * tunnel hostname is only valid while that one cloudflared process lives, and the
 * measured sequence was:
 *
 *   06/10 09:48  runtime/local-studio-url.txt written with
 *                brakes-suggested-thrown-follow.trycloudflare.com, and that value
 *                pushed to Vercel production.
 *   06/10 18:39  the tunnel process terminated ("Tunnel server stopped",
 *                "no more connections active and exiting").
 *   after        that hostname is NXDOMAIN. Vercel's edge could not resolve the
 *                rewrite target in src/proxy.js and answered every custom-domain
 *                request with 502 DNS_HOSTNAME_NOT_FOUND - while
 *                /api/competitor/stats reported 0 items and the workforce
 *                heartbeat failed 5 runs in a row.
 *
 * The self-healing logic was the bug, not a workaround for it. Re-pointing the
 * alias cannot fix an already-dead target, so the failure was silent and permanent
 * until a human noticed: every automatic recovery made the next outage more likely.
 *
 * THE FIX IS THE STABLE TUNNEL, NOT A NEW QUICK TUNNEL. The named Cloudflare
 * tunnel already serves studio.pctechguyonline.com -> localhost:3000 on permanent,
 * Cloudflare-managed DNS, so Vercel now proxies to that hostname instead:
 *
 *   https://aigen.pctechguy.app (Vercel)
 *     -> rewrite, src/proxy.js, LOCAL_STUDIO_PROXY_URL
 *     -> https://studio.pctechguyonline.com (Cloudflare, stable DNS)
 *     -> cloudflared named tunnel 2f605490-e53f-4b91-9b9d-f6ffc8fec7d1
 *     -> localhost:3000 (container aigen_app)
 *
 * It does not change when a tunnel restarts, so nothing needs republishing.
 *
 * Running this script is now pointless and will not touch Vercel. Starting the
 * studio should be `docker compose -f deployment/self-hosted/docker-compose.yml up
 * -d aigen`; the named tunnel is started separately and is already running.
 */
console.log('publishing retired - Vercel proxies to the named tunnel (studio.pctechguyonline.com).');
console.log('This script no longer changes Vercel config. See the comment above for why.');
process.exit(0);
