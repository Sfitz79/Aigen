/**
 * Proves whether Reddit lead capture can actually WORK right now: password grant,
 * then a live search of the subreddits a PC buyer uses.
 * Only lengths and counts are printed - never a token or credential.
 */
const https = require('node:https');

function post(host, path, headers, body) {
  return new Promise((resolve) => {
    const req = https.request({ hostname: host, path, method: 'POST', headers, timeout: 20000 }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(d) }); } catch { resolve({ status: res.statusCode, body: null, raw: d.slice(0, 200) }); } });
    });
    req.on('error', (e) => resolve({ status: 0, err: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, err: 'timeout' }); });
    if (body) req.write(body);
    req.end();
  });
}
function get(host, path, headers) {
  return new Promise((resolve) => {
    const req = https.request({ hostname: host, path, method: 'GET', headers, timeout: 20000 }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(d) }); } catch { resolve({ status: res.statusCode, body: null }); } });
    });
    req.on('error', (e) => resolve({ status: 0, err: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, err: 'timeout' }); });
    req.end();
  });
}

(async () => {
  const auth = Buffer.from(process.env.REDDIT_CLIENT_ID + ':' + process.env.REDDIT_CLIENT_SECRET).toString('base64');
  const form = new URLSearchParams({
    grant_type: 'password',
    username: process.env.REDDIT_USERNAME,
    password: process.env.REDDIT_PASSWORD,
  }).toString();

  console.log('=== STEP 1: reddit password grant ===');
  const t = await post('www.reddit.com', '/api/v1/access_token', {
    Authorization: 'Basic ' + auth,
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': process.env.REDDIT_USER_AGENT,
    'Content-Length': Buffer.byteLength(form),
  }, form);

  if (t.status !== 200 || !t.body || !t.body.access_token) {
    console.log('  FAILED  status=' + t.status + '  ' + (t.body ? JSON.stringify(t.body).slice(0, 140) : (t.err || t.raw || 'no body')));
    console.log('\n  => Lead capture CANNOT work. This is the blocker.');
    process.exit(1);
  }
  console.log('  OK  token received (' + t.body.access_token.length + ' chars), scope=' + t.body.scope);

  console.log('\n=== STEP 2: live search of PC-buying subreddits ===');
  const headers = { Authorization: 'Bearer ' + t.body.access_token, 'User-Agent': process.env.REDDIT_USER_AGENT };
  let totalNew = 0;
  for (const sub of ['buildapcforme', 'PCBuild', 'UKPCBuilders']) {
    const q = '/r/' + sub + '/new.json?limit=25';
    const r = await get('oauth.reddit.com', q, headers);
    if (r.status === 200 && r.body && r.body.data && r.body.data.children) {
      const posts = r.body.data.children;
      const fresh = posts.filter((p) => Date.now() - p.data.created_utc * 1000 < 86400000);
      totalNew += fresh.length;
      console.log('  r/' + sub.padEnd(16) + ' ' + r.status + '  posts=' + posts.length + '  under 24h=' + fresh.length);
    } else {
      console.log('  r/' + sub.padEnd(16) + ' ' + r.status + '  ' + (r.err || 'no data') + '  <-- FAILED');
    }
  }
  console.log('\n  posts under 24h across the three subs: ' + totalNew);
  console.log(totalNew > 0
    ? '  => The pipeline CAN fetch. If leads are not arriving, the fault is in scheduling/triggering, not access.'
    : '  => No fresh posts at all. Nothing downstream can fix that; it is genuinely quiet right now.');
})();