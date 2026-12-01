const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = 'C:/Users/simon/OneDrive/PCTECHGUY/aigen';

// Log in the same way the studio expects: a signed `aigen_session` cookie.
const env = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8');
const m = env.match(/^AUTH_PASSWORD\s*=\s*["']?([^"'\r\n]+)["']?\s*$/m);
const password = m[1].trim();

const BASE = process.argv[2] || 'http://localhost:3000';

(async () => {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const cookie = (login.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  console.log(`login: ${login.status}`);

  const res = await fetch(`${BASE}/api/ops`, { headers: { Cookie: cookie } });
  const json = await res.json();
  const d = json.data || json;
  console.log(`ops: ${res.status}`);

  const LONG = 'Showing one would be inventing a number';

  console.log('\n--- the Automation panel stat tile + Local SEO footnote now read ---');
  console.log('  ' + (d.overview?.localRankSummary || '(missing!)'));

  console.log('\n--- advisor notes mentioning rank ---');
  for (const n of d.advisor || []) {
    if (/rank/i.test(n.title) || /rank/i.test(n.detail)) {
      console.log(`  [${n.title}] ${n.detail}`);
      console.log(`    -> contains the long sentence? ${n.detail.includes(LONG)}`);
    }
  }

  console.log('\n--- how many times does the long justification appear in the WHOLE payload? ---');
  const raw = JSON.stringify(d);
  const count = raw.split(LONG).length - 1;
  console.log(`  ${count} occurrence(s) (was 3 before: tile note, section footnote, advisor)`);
  console.log('  rankReason still available for API consumers: ' + (d.overview?.localRankReason ? 'yes' : 'NO'));

  console.log('\n--- the financials note (was wrongly claiming local rank needs GA4) ---');
  for (const n of d.advisor || []) {
    if (/financial/i.test(n.title)) console.log(`  [${n.title}] ${n.detail}`);
  }
})();
