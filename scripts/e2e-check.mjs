async function runE2E() {
  const base = 'http://localhost:3000';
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

  for (const a of apis) {
    try {
      const res = await fetch(base + a.url, { method: a.method });
      const ok = res.status >= 200 && res.status < 400;
      console.log(`API ${a.url.padEnd(22)} -> Status ${res.status} ${ok ? '✓ OK' : '✕ FAIL'}`);
    } catch (e) {
      console.log(`API ${a.url.padEnd(22)} -> ERROR: ${e.message}`);
    }
  }

  console.log('\n=== 3. TESTING MARKETING GENIE & CEO CHAT PROTOCOL ===');
  try {
    const welcomeRes = await fetch(base + '/api/genie/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ welcome: true, target: 'marketing', agent: 'marketing_genie' })
    });
    const welcomeData = await welcomeRes.json();
    console.log('Marketing Welcome API:', welcomeRes.status, welcomeData.result ? '✓ Got Greeting' : '✕ No Greeting');
  } catch (e) {
    console.log('Marketing Welcome API error:', e.message);
  }

  try {
    const ceoWelcomeRes = await fetch(base + '/api/genie/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ welcome: true, target: 'ceo', role: 'ceo' })
    });
    const ceoWelcomeData = await ceoWelcomeRes.json();
    console.log('CEO Welcome API:', ceoWelcomeRes.status, ceoWelcomeData.result ? '✓ Got CEO Briefing' : '✕ No Briefing');
  } catch (e) {
    console.log('CEO Welcome API error:', e.message);
  }

  console.log('\n=== 4. TESTING R&D SCOUT GO/IMPLEMENT CTA ===');
  try {
    const rdRes = await fetch(base + '/api/rd-scout');
    const rdData = await rdRes.json();
    console.log('R&D Scout GET API:', rdRes.status, `Total findings: ${rdData.total || 0}, Implemented: ${rdData.implementedCount || 0}`);
    if (rdData.findings && rdData.findings[0]) {
      const targetFinding = rdData.findings[0];
      const implRes = await fetch(base + '/api/owner-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rd-implement', id: targetFinding.id })
      });
      const implData = await implRes.json();
      console.log('R&D Scout Go/Implement API:', implRes.status, implData.ok ? '✓ Authorized & Implemented with Manager Guidance' : '✕ Implementation Failed');
    }
  } catch (e) {
    console.log('R&D Scout test error:', e.message);
  }

  console.log('\n=== 5. TESTING WORKFORCE SINGLE JOB EXECUTION ===');
  try {
    const wfRes = await fetch(base + '/api/workforce?job=market-pulse', { method: 'POST' });
    const wfData = await wfRes.json();
    console.log('Workforce Single Job API:', wfRes.status, wfData.ok ? '✓ Executed Single Job (market-pulse)' : '✕ Job Failed');
  } catch (e) {
    console.log('Workforce Single Job test error:', e.message);
  }

  console.log('\n=== E2E CHECK FINISHED: ' + passCount + '/' + routes.length + ' routes verified ===');
}

runE2E();
