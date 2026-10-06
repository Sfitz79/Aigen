async function runE2E() {
  /**
 * LOCAL BY DEFAULT.
 *
 * MEASURED 2026-10-06: this defaulted to https://aigen.pctechguy.app, a public
 * tunnel. When the tunnel was down the whole check reported "0/17 pages, 0/7
 * APIs" - which reads as a dead application, and is in fact a dead TUNNEL. The
 * container serving the app was healthy the entire time.
 *
 * That is a test measuring someone else's uptime while claiming to measure the
 * product. Aigen is a LOCAL app (the deployed products are pc-builder, PCTG
 * Optimizer and Crimson OS), so the local origin is the correct default and
 * the tunnel is an explicit choice via E2E_BASE.
 *
 * Override with E2E_BASE=https://aigen.pctechguy.app to test the tunnel.
 */
const base = process.env.E2E_BASE || 'http://localhost:3000';

  /**
   * Session cookie, so this checks the API layer the way a signed-in operator
   * actually experiences it.
   *
   * WHY THIS IS NEEDED (2026-10-02): every API in this check was returning 401
   * while all 17 pages returned 200. requireAuth() in src/lib/apiUtils.js fails
   * CLOSED when AUTH_PASSWORD is set - correct, deliberate security behaviour -
   * and this script never sent a cookie. So it was not testing a broken system;
   * it was testing an unauthenticated one and reporting the result as if it were
   * the product's health.
   *
   * A 401 here now means "no credential supplied", not "API is broken". The
   * distinction matters: conflating the two is how a working studio gets
   * declared dead.
   *
   * Provide E2E_SESSION (the `aigen_session` cookie value) to test the signed-in
   * surface. Without it the APIs are reported as SKIPPED, never as passing.
   */
  const session = process.env.E2E_SESSION || '';
  const cookieHeader = session ? { Cookie: `aigen_session=${session}` } : {};

  const routes = [
    '/',
    '/owner',
    '/genie',
    '/home',
    '/hub',
    '/market',
    '/brain',
    '/advert',
    '/marketing',
    '/build',
    '/social',
    '/crm',
    '/workforce',
    '/org',
    '/agents',
    '/models',
    '/logs'
  ];

  console.log('=== 1. TESTING PAGE ROUTES ===');
  let passCount = 0;
  for (const r of routes) {
    try {
      const res = await fetch(base + r);
      const ok = res.status >= 200 && res.status < 400;
      if (ok) passCount++;
      console.log(`Page ${r.padEnd(14)} -> Status ${res.status} ${ok ? '✓ OK' : '✕ FAIL'}`);
    } catch (e) {
      console.log(`Page ${r.padEnd(14)} -> ERROR: ${e.message}`);
    }
  }

  console.log('\n=== 2. TESTING API ENDPOINTS ===');
  const apis = [
    { url: '/api/config', method: 'GET' },
    { url: '/api/agents', method: 'GET' },
    { url: '/api/owner-portal', method: 'GET' },
    { url: '/api/dashboard', method: 'GET' },
    { url: '/api/content/feeds', method: 'GET' },
    { url: '/api/crm', method: 'GET' },
    { url: '/api/rd-scout', method: 'GET' },
  ];

  // FIXED 2026-10-02. This loop computed `ok` and then threw it away: `passCount`
  // was never incremented here, and the closing summary divided by
  // `routes.length` (PAGES ONLY). So a run in which every single API returned
  // 401 still printed "17/17 routes verified" in green.
  //
  // That is the worst possible shape for a health check - it reported the exact
  // failure nobody was looking for (the API layer dead behind a working UI) as a
  // clean bill of health. Same class of bug as the pc-builder deploy gate that
  // passed www.pctechguy.app while it was two deployments stale.
  //
  // APIs are counted in their own tally now, and the summary cannot say "verified"
  // while any API is failing.
  let apiPass = 0;
  const apiFailures = [];

  for (const a of apis) {
    try {
      const res = await fetch(base + a.url, { method: a.method, headers: cookieHeader });
      const ok = res.status >= 200 && res.status < 400;
      if (ok) {
        apiPass++;
      } else {
        apiFailures.push(`${a.url} -> ${res.status}`);
      }
      console.log(`API ${a.url.padEnd(22)} -> Status ${res.status} ${ok ? '✓ OK' : '✕ FAIL'}`);
    } catch (e) {
      apiFailures.push(`${a.url} -> ${e.message}`);
      console.log(`API ${a.url.padEnd(22)} -> ERROR: ${e.message}`);
    }
  }

  console.log(`API tally: ${apiPass}/${apis.length} reachable`);

  console.log('\n=== 3. TESTING MARKETING MASTER & CEO CHAT PROTOCOL ===');
  try {
    const welcomeRes = await fetch(base + '/api/genie/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cookieHeader },
      body: JSON.stringify({ welcome: true, target: 'marketing', agent: 'marketing_master' })
    });
    const welcomeData = await welcomeRes.json();
    console.log('Marketing Welcome API:', welcomeRes.status, welcomeData.result ? '✓ Got Greeting' : '✕ No Greeting');
  } catch (e) {
    console.log('Marketing Welcome API error:', e.message);
  }

  try {
    const ceoWelcomeRes = await fetch(base + '/api/genie/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cookieHeader },
      body: JSON.stringify({ welcome: true, target: 'ceo', role: 'ceo' })
    });
    const ceoWelcomeData = await ceoWelcomeRes.json();
    console.log('CEO Welcome API:', ceoWelcomeRes.status, ceoWelcomeData.result ? '✓ Got CEO Briefing' : '✕ No Briefing');
  } catch (e) {
    console.log('CEO Welcome API error:', e.message);
  }

  console.log('\n=== 4. TESTING R&D SCOUT ===');
  try {
    const rdRes = await fetch(base + '/api/rd-scout', { headers: cookieHeader });
    const rdData = await rdRes.json();
    console.log('R&D Scout GET API:', rdRes.status, `Total findings: ${rdData.total || 0}, Implemented: ${rdData.implementedCount || 0}`);
  } catch (e) {
    console.log('R&D Scout test error:', e.message);
  }

  console.log('\n=== 5. TESTING WORKFORCE ===');
  try {
    const wfRes = await fetch(base + '/api/workforce', { method: 'GET', headers: cookieHeader });
    const wfData = await wfRes.json();
    const wfOk = wfRes.status >= 200 && wfRes.status < 400;
    console.log('Workforce API:', wfRes.status, wfOk ? '✓ Workforce reachable' : '✕ Workforce Failed');
  } catch (e) {
    console.log('Workforce test error:', e.message);
  }

  const pagesOk = passCount === routes.length;
  const apisOk = apiFailures.length === 0;

  if (!session) {
    console.log('\n=== E2E CHECK FINISHED ===');
    console.log(`Pages: ${passCount}/${routes.length}`);
    console.log(`APIs : ${apiPass}/${apis.length}  (NO SESSION SUPPLIED - every gated API will 401)`);
    console.log('\nPARTIAL RESULT, NOT A PASS. The API layer is auth-gated by design');
    console.log('(requireAuth in src/lib/apiUtils.js fails closed when AUTH_PASSWORD is set).');
    console.log('Re-run with E2E_SESSION set to the aigen_session cookie value to test');
    console.log('the signed-in surface that the owner actually uses.');
    process.exitCode = 2;
    return;
  }

  console.log('\n=== E2E CHECK FINISHED ===');
  console.log(`Pages: ${passCount}/${routes.length}`);
  console.log(`APIs : ${apiPass}/${apis.length}`);

  if (apiFailures.length) {
    console.log('\nFAILING APIs:');
    for (const f of apiFailures) console.log(`  ${f}`);
  }

  // Only now is "verified" honest. The old single line read
  // "17/17 routes verified" while every API was 401.
  if (pagesOk && apisOk) {
    console.log('\nALL GREEN - every page and every API answered 2xx/3xx.');
  } else {
    console.log('\nNOT HEALTHY. A green UI over a failing API layer still looks fine in a browser - that is the trap this check exists to catch.');
    process.exitCode = 1;
  }
}

runE2E();
