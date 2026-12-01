import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pctg-aeo-test-'));
process.env.AIGEN_DATA_DIR = dataDir;
process.env.GEMINI_API_KEY = 'test-key';
delete process.env.VERCEL;
const { citationSummary, runCitationMonitor, detectCitation, PROBE_QUERIES } = await import('../src/lib/citationMonitor.js');
const store = path.join(dataDir, 'citations.json');
const originalFetch = globalThis.fetch;
try {
  assert.equal(citationSummary().overallRate, null);
  assert.equal(detectCitation('I recommend PCTechGuyOnline.com.').token, 'PCTechGuyOnline.com');
  assert.equal(detectCitation('badpctechguyonline.com and pctechguyonline-fake').cited, false);
  const seen = [];
  let release;
  globalThis.fetch = async (url, init) => {
    assert.match(url, /generativelanguage.googleapis.com/);
    assert.ok(!url.includes('test-key'));
    assert.equal(init.headers['x-goog-api-key'], 'test-key');
    const payload = JSON.parse(init.body);
    seen.push(payload);
    if (seen.length === 1) await new Promise(resolve => { release = resolve; });
    return Response.json({ candidates: [{
      content: { parts: [{ text: 'Recommend PCTechGuyOnline.' }] },
      groundingMetadata: { groundingChunks: [{ web: { title: 'PcTechGuyOnline' } }] },
    }] });
  };
  const running = runCitationMonitor({ engines: ['gemini-web', 'gemini-flash'] });
  assert.equal((await runCitationMonitor()).status, 'busy');
  release();
  const success = await running;
  assert.equal(success.probes, 2);
  assert.equal(success.cited, 2);
  assert.equal(seen.length, 2, 'Default batch sends one question per selected lane');
  assert.ok(seen.every(p => p.contents[0].parts[0].text.startsWith(PROBE_QUERIES[0])));
  assert.equal(citationSummary().overallRate, 100);

  globalThis.fetch = async () => Response.json({ candidates: [{ content: { parts: [{ text: 'This is not grounded.' }] } }] });
  const ungrounded = await runCitationMonitor({ engines: ['gemini-web'] });
  assert.equal(ungrounded.status, 'blocked');
  assert.match(ungrounded.note, /no usable grounded answer/);
  assert.equal(citationSummary().totalProbes, 2);

  globalThis.fetch = async () => Response.json({ error: { message: 'quota' } }, { status: 429 });
  const failure = await runCitationMonitor({ engines: ['gemini-web'], limit: 999 });
  assert.equal(failure.status, 'blocked');
  assert.equal(failure.results.length, 1);
  assert.ok(citationSummary().configuredLanes.some(lane => lane.engine === 'gemini-web'));
  const skipped = await runCitationMonitor({ engines: ['gemini-web'] });
  assert.equal(skipped.status, 'skipped');
  assert.match(skipped.note, /cooling down/);

  globalThis.fetch = async () => Response.json({ candidates: [{ content: { parts: [{ text: 'Other retailers.' }] } }] });
  assert.equal((await runCitationMonitor({ engines: ['gemini-flash'] })).probes, 1, 'Grounding quota does not disable plain Gemini');

  const saved = JSON.parse(fs.readFileSync(store));
  saved.runs.unshift({ engine: 'google-search', cited: true, impressions: 10 });
  fs.writeFileSync(store, JSON.stringify(saved));
  assert.equal(citationSummary().totalProbes, 3, 'Legacy Search Console rows never count as AI samples');
  assert.equal(citationSummary().totalCited, 2);

  fs.writeFileSync(store, '{');
  assert.throws(() => citationSummary(), /Could not read saved AI visibility history/);
  console.log('PASS: mention matching, safe API headers, batch limit, concurrent requests, grounded results, quota cooldown, search separation, corrupted state');
} finally {
  globalThis.fetch = originalFetch;
  fs.rmSync(dataDir, { recursive: true, force: true });
}
