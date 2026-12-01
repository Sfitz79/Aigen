import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Run in a fresh process with the repo's ext-loader. All external I/O is captured.
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-messenger-proof-'));
process.env.AIGEN_DATA_DIR = sandbox;
process.env.LLM_PROVIDER = 'ollama';
process.env.CLOUD_API_URL = 'https://muse-model.invalid/v1/chat/completions';
process.env.CLOUD_API_KEY = 'simulation-model-key';
process.env.CLOUD_MODEL = 'simulation-model';
process.env.AUTH_PASSWORD = 'simulation-studio-password';
delete process.env.BLOB_STORE_ID;
delete process.env.BLOB_READ_WRITE_TOKEN;

const { createMuseMessengerWebhook, simulateMuseMessenger, generateMuseReply } = await import('../src/lib/museMessenger.js');
const { CONFIG } = await import('../src/lib/config.js');
const { NextRequest } = await import('next/server');
const { makeToken, SESSION_COOKIE } = await import('../src/lib/auth.js');
const simulator = await import('../src/app/api/muse/messenger/test/route.js');
const originalFetch = globalThis.fetch;
const network = [];
globalThis.fetch = async (url, options = {}) => {
  network.push({ url: String(url), options });
  if (String(url) === 'https://muse-model.invalid/v1/chat/completions') {
    return Response.json({ choices: [{ message: { content: 'Thanks for your message. Which PC would you like help with?' } }] });
  }
  if (String(url) === 'https://graph.facebook.com/v21.0/111111111/messages') {
    return Response.json({ recipient_id: '222222222', message_id: 'simulated-outbound' });
  }
  throw new Error('Unexpected external request in simulation');
};

const config = { appSecret: 'fixture-secret', verifyToken: 'fixture-verify', pageId: '111111111', token: 'fixture-page-token' };
const settings = async () => config;
const message = (id = 'mid-one', extra = {}) => ({ sender: { id: '222222222' }, recipient: { id: config.pageId }, timestamp: Date.now(), message: { mid: id, text: 'Can you help with my PC?', ...extra } });
const payload = (events = [message()], page = config.pageId) => ({ object: 'page', entry: [{ id: page, messaging: events }] });
const request = (body, signature = true) => {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request('https://local.test/api/social/webhook/muse', {
    method: 'POST', body: raw,
    headers: { 'x-hub-signature-256': signature ? 'sha256=' + crypto.createHmac('sha256', config.appSecret).update(raw).digest('hex') : 'sha256=' + '0'.repeat(64) },
  });
};
let checks = 0;
const check = (condition) => { assert(condition); checks += 1; };
try {
  const publicWebhook = createMuseMessengerWebhook({ settings, generateReply: () => { throw new Error('Public model must stay disabled'); }, sendReply: () => { throw new Error('Public sender must stay disabled'); } });
  const verify = await publicWebhook.GET(new Request('https://local.test/?hub.mode=subscribe&hub.verify_token=fixture-verify&hub.challenge=test-challenge'));
  check(verify.status === 200 && await verify.text() === 'test-challenge');
  check((await publicWebhook.GET(new Request('https://local.test/?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=x'))).status === 403);
  check((await createMuseMessengerWebhook({ settings: async () => ({ ...config, verifyToken: '' }) }).GET(new Request('https://local.test/'))).status === 503);
  check((await publicWebhook.POST(request(payload(), false))).status === 401);
  check((await publicWebhook.POST(request('{malformed'))).status === 400);
  check((await publicWebhook.POST(request({ object: 'instagram' }))).status === 400);
  check((await publicWebhook.POST(request(' '.repeat(65537)))).status === 413);
  check((await createMuseMessengerWebhook({ settings: async () => ({ ...config, appSecret: '' }) }).POST(request(payload()))).status === 503);
  const disabled = await (await publicWebhook.POST(request({ ...payload(), simulation: true, enabled: true }))).json();
  check(disabled.mode === 'disabled' && disabled.repliesSent === 0 && network.length === 0);

  // Actual cloud adapter and existing Send API helper, both intercepted above.
  const simulated = createMuseMessengerWebhook({ settings, simulation: true });
  const sent = await simulated.POST(request(payload()));
  check(sent.status === 200 && network.length === 2);
  const cloud = JSON.parse(network[0].options.body);
  const outgoing = JSON.parse(network[1].options.body);
  check(cloud.model === 'simulation-model' && cloud.max_tokens === 600);
  check(outgoing.recipient.id === '222222222' && outgoing.messaging_type === 'RESPONSE');
  check(outgoing.message.text.includes('Which PC') && CONFIG.llmProvider === 'ollama');
  await simulated.POST(request(payload()));
  check(network.length === 2);
  const ignored = [message('echo', { is_echo: true }), message('attachment', { attachments: [{}] }), { ...message('old'), timestamp: Date.now() - 25 * 3600000 }, { ...message('wrong-recipient'), recipient: { id: '999999999' } }];
  await simulated.POST(request(payload(ignored)));
  await simulated.POST(request(payload([message('wrong-page')], '999999999')));
  check(network.length === 2);

  let release;
  let started;
  const gate = new Promise((resolve) => { release = resolve; });
  const firstStarted = new Promise((resolve) => { started = resolve; });
  let captures = 0;
  const concurrent = createMuseMessengerWebhook({ settings, simulation: true, generateReply: async () => { started(); await gate; return 'A single reply'; }, sendReply: async () => { captures += 1; } });
  const first = concurrent.POST(request(payload([message('concurrent')])));
  await firstStarted;
  const duplicate = await (await concurrent.POST(request(payload([message('concurrent')])))).json();
  release();
  await first;
  check(duplicate.results[0].status === 'duplicate' && captures === 1);
  let attempts = 0;
  const uncertain = createMuseMessengerWebhook({ settings, simulation: true, generateReply: async () => 'A reply', sendReply: async () => { attempts += 1; throw new Error('Simulated timeout after possible delivery'); } });
  check((await uncertain.POST(request(payload([message('uncertain')])))).status === 503);
  const retried = await (await uncertain.POST(request(payload([message('uncertain')])))).json();
  check(attempts === 1 && retried.results[0].previousStatus === 'delivery-unknown');

  const beforePreview = network.length;
  const preview = await simulateMuseMessenger('Synthetic message');
  check(preview.ok && preview.model.provider === 'simulated' && preview.externallySent === false && preview.captures.length === 1 && network.length === beforePreview);
  const apiPreview = await simulateMuseMessenger('Synthetic model test', { useConfiguredApi: true });
  check(apiPreview.ok && apiPreview.externallySent === false && network.length === beforePreview + 1);
  check((await simulator.POST(new NextRequest('https://local.test/api/muse/messenger/test', { method: 'POST', body: JSON.stringify({ text: 'Test' }) }))).status === 401);
  const cookie = `${SESSION_COOKIE}=${await makeToken(Date.now() + 60000, process.env.AUTH_PASSWORD)}`;
  const response = await simulator.POST(new NextRequest('https://local.test/api/muse/messenger/test', { method: 'POST', headers: { cookie }, body: JSON.stringify({ text: 'Synthetic owner test' }) }));
  const ownerPreview = await response.json();
  check(response.status === 200 && ownerPreview.externallySent === false && ownerPreview.captures[0].recipient.id === '222222222');
  console.log(`PASS: ${checks} Muse checks. Signed webhook, disabled public replies, simulated cloud and actual Send API helper, echo/age/page filtering, retries, concurrency and authenticated preview.`);
  console.log('External network requests: 0. Genie provider remains Ollama.');
} finally {
  globalThis.fetch = originalFetch;
  // sandbox is the exact temporary directory allocated by mkdtemp above.
  fs.rmSync(sandbox, { recursive: true, force: true });
}
