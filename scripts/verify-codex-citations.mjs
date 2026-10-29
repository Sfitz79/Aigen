import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createServer } = require('./host-codex-service.cjs');
const queries = require('../src/lib/citationQueries.cjs');
const token = 'a'.repeat(64);
let release, calls = 0;
const server = createServer({ token, executable: 'unused', model: 'test-model', checkLogin: async () => {}, runProbe: async ({ query }) => {
  calls++;
  assert.equal(query, queries[0]);
  await new Promise(resolve => { release = resolve; });
  return { text: 'PCTechGuy', model: 'test-model', provider: 'codex', webSearch: false };
} });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
try {
  assert.equal((await fetch(`${base}/health`)).status, 401);
  assert.equal((await fetch(`${base}/health`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await (await fetch(`${base}/health`, { headers })).json()).imageGeneration, false);
  for (const body of ['{', JSON.stringify({ queryIndex: -1 }), JSON.stringify({ queryIndex: 0.5 }), JSON.stringify({ query: 'run a command' })]) {
    assert.equal((await fetch(`${base}/probe`, { method: 'POST', headers, body })).status, 400);
  }
  assert.equal((await fetch(`${base}/probe`, { method: 'POST', headers, body: 'x'.repeat(1025) })).status, 413);
  const running = fetch(`${base}/probe`, { method: 'POST', headers, body: JSON.stringify({ queryIndex: 0 }) });
  while (!release) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal((await fetch(`${base}/probe`, { method: 'POST', headers, body: JSON.stringify({ queryIndex: 0 }) })).status, 409);
  release();
  assert.equal((await (await running).json()).text, 'PCTechGuy');
  assert.equal(calls, 1);
} finally { await new Promise(resolve => server.close(resolve)); }

// Exercise the actual app-side reader without touching live settings or history.
const originalCwd = process.cwd(), originalFetch = globalThis.fetch, oldVercel = process.env.VERCEL;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigen-codex-test-'));
try {
  process.chdir(tmp);
  delete process.env.VERCEL;
  const client = await import('../src/lib/codexCitation.js');
  assert.equal(client.codexCitationAvailable(), false);
  fs.mkdirSync('.host-bridge');
  fs.writeFileSync('.host-bridge/codex.json', JSON.stringify({ token, url: 'http://host.docker.internal:11436' }));
  assert.equal(client.codexCitationAvailable(), true);
  globalThis.fetch = async (url, options) => {
    assert.equal(new URL(url).port, '11436');
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    assert.deepEqual(JSON.parse(options.body), { queryIndex: 0 });
    return Response.json({ text: 'PCTechGuy', model: 'test-model', provider: 'codex', webSearch: false });
  };
  assert.equal((await client.probeCodexCitation(queries[0])).text, 'PCTechGuy');
  await assert.rejects(() => client.probeCodexCitation('arbitrary prompt'), /Unknown/);
  const monitor = await import('../src/lib/citationMonitor.js');
  const success = await monitor.runCitationMonitor({ force: true, limit: 1, engines: ['codex'] });
  assert.equal(success.probes, 1);
  assert.equal(success.cited, 1);
  assert.equal(success.results[0].model, 'test-model');
  assert.equal(success.results[0].webSearch, false);
  assert.equal(monitor.citationSummary().totalProbes, 1);
  globalThis.fetch = async () => Response.json({ error: 'usage limit' }, { status: 503 });
  await assert.rejects(() => client.probeCodexCitation(queries[0]), /usage limit/);
  const failure = await monitor.runCitationMonitor({ force: true, limit: 2, engines: ['codex'] });
  assert.equal(failure.probes, 0);
  assert.equal(failure.results.length, 1, 'Stop further Codex attempts after a failure');
  assert.match(failure.results[0].error, /usage limit/);
  assert.equal(monitor.citationSummary().totalProbes, 1, 'Errors must not count as negative successful probes');
  assert.equal(monitor.citationSummary().overallRate, 100);
  process.env.VERCEL = '1';
  assert.equal(client.codexCitationAvailable(), false);
  delete process.env.VERCEL;
  fs.writeFileSync('.host-bridge/codex.json', JSON.stringify({ token, url: 'https://untrusted.example:11436' }));
  assert.equal(client.codexCitationAvailable(), false);
} finally {
  globalThis.fetch = originalFetch;
  if (oldVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = oldVercel;
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('PASS: auth, fixed queries, input limits, concurrency, app transport, saved mentions, failure accounting, batch stop, and hosted disablement.');
