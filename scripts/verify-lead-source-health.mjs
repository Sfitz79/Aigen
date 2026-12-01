import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

process.env.AIGEN_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aigen-feed-health-'));
const { writeJson } = await import('../src/lib/content.js');
const { runKeywordSearch } = await import('../src/lib/leadSearch.js');
const config = { sources: { rss: { enabled: true } } };
writeJson('lead-feeds.json', [{ name: 'Manual Reddit', url: 'https://www.reddit.com/r/buildapc/.rss' }]);
let result = await runKeywordSearch({ sources: ['rss'], dryRun: true, config });
assert.equal(result.bySource.rss.configured, false);
assert.match(result.bySource.rss.note, /Reddit monitoring is manual/);
const server = http.createServer((req, res) => {
  if (req.url === '/broken') { res.writeHead(503); res.end('Unavailable'); }
  else { res.setHeader('content-type', 'application/rss+xml'); res.end('<rss><channel><item><title>PC gaming news</title><link>https://example.com/item</link><description>UK PC news</description><pubDate>Thu, 12 Nov 2026 12:00:00 GMT</pubDate></item></channel></rss>'); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
try {
  const base = `http://127.0.0.1:${server.address().port}`;
  writeJson('lead-feeds.json', [{ name: 'Working', url: base }, { name: 'Broken', url: base + '/broken' }]);
  result = await runKeywordSearch({ sources: ['rss'], dryRun: true, config });
  assert.equal(result.scanned, 1);
  assert.match(result.bySource.rss.error, /1\/2 RSS feeds failed: Broken: HTTP 503/);
  console.log('LEAD SOURCE HEALTH PASSED: excluded Reddit feeds explain manual monitoring; failed RSS feeds are exposed while working feeds still scan.');
} finally { server.close(); }
