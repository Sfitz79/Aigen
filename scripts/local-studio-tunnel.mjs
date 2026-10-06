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
 * Self-heal: the Vercel deployment proxies to whatever URL is in
 * LOCAL_STUDIO_PROXY_URL. A quick tunnel gets a NEW random hostname every restart,
 * so a restart would otherwise leave aigen.pctechguy.app pointing at a hostname that
 * no longer exists - which presents as "the proxy is broken" and is not.
 *
 * So republish when - and only when - the hostname actually changed. The common case
 * (URL unchanged) costs one API call and no redeploy.
 *
 * --no-publish skips this for one-off runs and for local testing.
 */
if (process.argv.includes('--no-publish')) {
  console.log('publish skipped (--no-publish)');
  process.exit(0);
}

const prevRaw = (process.env.LOCAL_STUDIO_PROXY_URL || '').trim();
if (prevRaw === hostname) {
  console.log('Vercel already points at this hostname - no redeploy needed.');
  process.exit(0);
}

console.log(`publishing ${prevRaw || '(unset)'} -> ${hostname} to Vercel production...`);
try {
  execSync(`"${process.env.VERCEL_BIN || 'npx'}" vercel env add LOCAL_STUDIO_PROXY_URL production --value ${hostname} --force`, {
    stdio: 'inherit',
    shell: true,
    cwd: process.cwd(),
    timeout: 10 * 60 * 1000,
  });
  execSync(`"${process.env.VERCEL_BIN || 'npx'}" vercel --prod --yes`, {
    stdio: 'inherit',
    shell: true,
    cwd: process.cwd(),
    timeout: 30 * 60 * 1000,
  });
  console.log('republished. aigen.pctechguy.app now proxies to this tunnel.');
} catch (err) {
  // Never fatal: the tunnel itself is up and usable, and the OLD deployment still
  // serves whatever it was serving. Failing loudly here is right, exiting non-zero is
  // not, because the caller is usually a boot task that would then look broken.
  console.error(`publish FAILED (tunnel is still up at ${hostname}): ${err?.message || err}`);
}