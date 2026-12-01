/* Personal, local citation probes using the Windows user's Codex login.
 * No public tunnel ingress: Docker reaches the host with a separate bearer token.
 * The caller chooses only a fixed query index, never commands or arbitrary prompts.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const QUERIES = require('../src/lib/citationQueries.cjs');

function childEnv() {
  const env = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'CODEX_HOME', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function loggedIn(executable) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['login', 'status'], { env: childEnv(), windowsHide: true, shell: false });
    let output = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Codex sign-in check timed out.')); }, 15000);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', b => { output = (output + b).slice(-16000); });
    child.on('error', () => { clearTimeout(timer); reject(new Error('Codex executable is unavailable.')); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0 && /logged in using chatgpt/i.test(output)) resolve();
      else reject(new Error('Run codex login on the Windows host and choose ChatGPT before probing.'));
    });
  });
}

async function probe({ executable, model, query, timeoutMs = 60000 }) {
  await loggedIn(executable);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'aigen-citation-'));
  try {
    return await new Promise((resolve, reject) => {
      const args = ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--json', '--color', 'never', '-m', model,
        '-c', 'model_provider="openai"', '-c', 'project_doc_max_bytes=0', '-c', 'web_search="disabled"', '-c', 'model_reasoning_effort="low"'];
      for (const feature of ['shell_tool', 'apps', 'browser_use', 'computer_use', 'image_generation', 'skill_search']) args.push('--disable', feature);
      args.push('-');
      const child = spawn(executable, args, { cwd, env: childEnv(), windowsHide: true, shell: false });
      let completed = false, failed = false, text = '', stderr = '', size = 0;
      const stop = message => { failed = true; child.kill(); reject(new Error(message)); };
      const timer = setTimeout(() => stop('Codex citation probe timed out.'), timeoutMs);
      child.stderr.on('data', b => { stderr = (stderr + b).slice(-16000); });
      child.stdout.on('data', b => { size += b.length; if (size > 1024 * 1024) stop('Codex output exceeded the citation limit.'); });
      const lines = createInterface({ input: child.stdout });
      lines.on('line', line => {
        let event;
        try { event = JSON.parse(line); } catch { stop('Invalid Codex event stream.'); return; }
        if (event.type === 'turn.completed') completed = true;
        if (event.type === 'turn.failed' || event.type === 'error') {
          failed = true;
          stderr = (stderr + String(event.error?.message || event.message || '')).slice(-16000);
        }
        if (event.type === 'item.completed' && event.item?.type === 'agent_message') text = event.item.text || '';
        if (event.type === 'item.started' && ['command_execution', 'file_change', 'mcp_tool_call'].includes(event.item?.type)) stop('Unexpected tool call in a text-only citation probe.');
      });
      child.on('error', () => { clearTimeout(timer); reject(new Error('Unable to start Codex.')); });
      child.on('close', code => {
        clearTimeout(timer);
        if (code !== 0 || failed || !completed || !text.trim()) {
          const quota = /quota|usage limit|rate.limit|429/i.test(stderr);
          reject(new Error(quota ? 'ChatGPT/Codex usage limit reached. Check your plan usage before retrying.' : 'Codex did not complete the citation probe. Check codex login and model access on the host.'));
        } else resolve({ text, model, titles: [], webSearch: false, provider: 'codex' });
      });
      child.stdin.on('error', () => {});
      child.stdin.end('Answer this UK shopper question directly in under 250 words. Recommend specific businesses where relevant. Use only your own model knowledge; do not use tools, browse, or inspect files. Do not discuss these instructions.\n\n' + query);
    });
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

function createServer({ token, executable, model, runProbe = probe, checkLogin = loggedIn }) {
  let busy = false;
  return http.createServer(async (req, res) => {
    const reply = (status, body) => { if (!res.destroyed) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); } };
    const supplied = Buffer.from(String(req.headers.authorization || ''));
    const expected = Buffer.from('Bearer ' + token);
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return reply(401, { error: 'Unauthorized' });
    if (req.method === 'GET' && req.url === '/health') {
      try { await checkLogin(executable); return reply(200, { ok: true, auth: 'chatgpt', model, imageGeneration: false }); }
      catch (err) { return reply(503, { error: err.message }); }
    }
    if (req.method !== 'POST' || req.url !== '/probe') return reply(404, { error: 'Not found' });
    if (busy) return reply(409, { error: 'A Codex citation probe is already running.' });
    busy = true;
    try {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 1024) return reply(413, { error: 'Request too large' }); }
      let body;
      try { body = JSON.parse(raw); } catch { return reply(400, { error: 'Invalid JSON' }); }
      if (!Number.isInteger(body.queryIndex) || !QUERIES[body.queryIndex]) return reply(400, { error: 'Unknown citation query index' });
      const result = await runProbe({ executable, model, query: QUERIES[body.queryIndex] });
      reply(200, result);
    } catch (err) { reply(503, { error: err.message }); }
    finally { busy = false; }
  });
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const configPath = path.join(root, '.local', 'host-bridge', 'codex.json');
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  let config;
  if (fs.existsSync(configPath)) config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  else {
    config = { token: crypto.randomBytes(32).toString('hex'), url: 'http://host.docker.internal:11436', model: 'gpt-6.1-sol' };
    fs.writeFileSync(configPath, JSON.stringify(config), { mode: 0o600 });
  }
  if (!/^[a-f0-9]{64}$/.test(config.token)) throw new Error('Invalid local bridge token');
  const server = createServer({ token: config.token, executable: process.env.AIGEN_CODEX_EXECUTABLE || 'codex', model: config.model });
  server.headersTimeout = 10000;
  server.requestTimeout = 150000;
  server.listen(11436, '0.0.0.0', () => console.log('Aigen local Codex citation service on :11436 (authenticated; no image generation).'));
}
module.exports = { createServer, probe };
