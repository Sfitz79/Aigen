/**
 * Auth-gate proof for src/proxy.js.
 *
 * Run:
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-auth-gate.mjs
 *
 * WHY THIS EXISTS. The TikTok domain-verification fix added a crawler bypass to
 * the network auth gate. A bypass in an auth gate is exactly the kind of change
 * that must be proven, not eyeballed - this app holds lead names and phone
 * numbers, and "I only added a narrow exception" is a claim, not evidence.
 *
 * This extracts the real decision functions from src/proxy.js (no copy, no
 * reimplementation) and asserts the full truth table: exactly one agent gets in,
 * exactly one path, and every other combination is still refused.
 */

import { readFileSync } from 'node:fs';

let passed = 0;
let failed = 0;

function check(label, actual, expected) {
  const ok = actual === expected;
  if (ok) {
    passed++;
    console.log(`  v ${label}`);
  } else {
    failed++;
    console.log(`  x ${label}  expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
  }
}

console.log('=== loading the REAL gate from src/proxy.js ===');

// Pull the decision logic out of the real source. The file imports Next and
// @/lib/auth at module scope, neither of which plain node can evaluate here, so
// we strip the imports and the export, keep the rest verbatim, and run that.
const src = readFileSync('src/proxy.js', 'utf8');
const body = src
  .replace(/^\s*import[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+(async\s+)?function\s+proxy[\s\S]*$/m, '');

const mod = await import(
  'data:text/javascript;base64,' +
  Buffer.from(`${body}\nexport { isPublic, isTikTokVerifier, ASSET_PATH, PUBLIC_EXACT };`).toString('base64')
);

const { isPublic, isTikTokVerifier, ASSET_PATH, PUBLIC_EXACT } = mod;

if (typeof isTikTokVerifier !== 'function') {
  console.error('  x could not load isTikTokVerifier from src/proxy.js - proof is INVALID');
  process.exit(1);
}
console.log('  v isTikTokVerifier loaded from source');

const UA = {
  tiktokBot: 'Mozilla/5.0 (compatible; TikTokBot/1.0; +https://www.tiktok.com)',
  tiktokSpider: 'Mozilla/5.0 (compatible; TikTokSpider/1.0)',
  bytespider: 'Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)',
  browser: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36',
  gptbot: 'Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.0; +https://openai.com/gptbot)',
};

console.log('\n=== the one agent that gets in ===');
check('TikTokBot on /', isTikTokVerifier('/', UA.tiktokBot), true);
check('TikTokSpider on /', isTikTokVerifier('/', UA.tiktokSpider), true);

console.log('\n=== every other agent stays out, including on / ===');
for (const [name, ua] of Object.entries(UA).filter(([k]) => !k.startsWith('tiktok'))) {
  check(`${name} on / is refused`, isTikTokVerifier('/', ua), false);
}

console.log('\n=== the bypass is path-scoped: root only ===');
for (const p of ['/home', '/leads', '/api/config', '/login', '/social', '/tiktok-callback', '/admin']) {
  check(`TikTokBot on ${p} is refused`, isTikTokVerifier(p, UA.tiktokBot), false);
}

console.log('\n=== defence in depth: proxy and robots.txt name the SAME agents ===');
const robots = readFileSync('public/robots.txt', 'utf8');
const robotsAllowed = [...robots.matchAll(/User-agent:\s*(\S+)\s*\nAllow:\s*\/\s*$/gm)].map((m) => m[1]);
check('robots.txt allows exactly TikTokBot + TikTokSpider',
  robotsAllowed.slice().sort().join(','), 'TikTokBot,TikTokSpider');
check('robots.txt still disallows the wildcard', /User-agent:\s*\*\s*\nDisallow:\s*\/\s*$/m.test(robots), true);
check('robots.txt still blocks Bytespider', /User-agent:\s*Bytespider\s*\nDisallow:\s*\/\s*$/m.test(robots), true);
check('robots.txt still blocks GPTBot', /User-agent:\s*GPTBot\s*\nDisallow:\s*\/\s*$/m.test(robots), true);
check('robots.txt still blocks ClaudeBot', /User-agent:\s*ClaudeBot\s*\nDisallow:\s*\/\s*$/m.test(robots), true);

console.log('\n=== customer PII stays behind the gate ===');
check('public/leads/leads.csv is NOT public', isPublic('/leads/leads.csv'), false);
check('/api/config is NOT public', isPublic('/api/config'), false);
check('a .csv is not treated as a static asset', ASSET_PATH.test('/leads/leads.csv'), false);
check('a .json is not treated as a static asset', ASSET_PATH.test('/content/brand-knowledge.json'), false);

console.log('\n=== the gate is not simply open ===');
check('/home requires auth', isPublic('/home'), false);
check('/ requires auth from the normal path list', isPublic('/'), false);
check('/login is public', isPublic('/login'), true);
check('/robots.txt is public', PUBLIC_EXACT.has('/robots.txt'), true);

console.log(`\n${failed === 0 ? 'AUTH GATE PROOF PASSED' : 'AUTH GATE PROOF FAILED'} - ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
