#!/usr/bin/env node
/**
 * Gate: client handover report (R&D finding 70266f4313) must produce a clean
 * A4, print-ready HTML report from live records, with no PDF dependency.
 */
import fs from 'node:fs';
import path from 'node:path';
import { summariseMonth, buildHandoverHtml, handoverFilename } from '../src/lib/clientHandover.js';

let failures = 0;
const ok = (msg) => console.log(`  PASS  ${msg}`);
const bad = (msg) => { failures += 1; console.log(`  FAIL  ${msg}`); };
const eq = (a, b, label) => { if (String(a) === String(b)) ok(label); else bad(`${label}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

const leads = [
  { date: '2026-10-05', status: 'new', score: 80, leadName: 'A' },
  { date: '2026-10-12', status: 'won', score: 50, leadName: 'B' },
  { date: '2026-09-30', status: 'new', score: 10, leadName: 'old' }, // different month
];
const published = [
  { date: '2026-10-07T10:00:00.000Z', platform: 'facebook-page', message: 'hi' },
  { date: '2026-10-20T10:00:00.000Z', platform: 'x', message: 'yo' },
  { date: '2026-09-15T10:00:00.000Z', platform: 'x', message: 'old' },
];
const jobs = [{ id: 'sweep', name: 'Lead sweep', status: 'done', history: [{ at: '2026-10-01T00:00:00Z', status: 'done' }, { at: '2026-10-02T00:00:00Z', status: 'error' }] }];

const summary = summariseMonth({ leads, published, workforceJobs: jobs, month: '2026-10' });
eq(summary.month, '2026-10', 'month echoed');
eq(summary.leads.total, 2, 'only October leads counted');
eq(summary.leads.hot, 1, 'hot lead count (score>=60)');
eq(summary.posts.total, 2, 'only October posts counted');
eq(summary.posts.byPlatform['facebook-page'], 1, 'platform bucket');
eq(summary.workforce.runs, 2, 'workforce runs');
eq(summary.workforce.errors, 1, 'workforce errors');

// default month = current
const s2 = summariseMonth({ leads, published, workforceJobs: jobs });
if (/^\d{4}-\d{2}$/.test(s2.month)) ok('default month is YYYY-MM');
else bad(`default month malformed: ${s2.month}`);

const html = buildHandoverHtml({ leads, published, workforceJobs: jobs, month: '2026-10', businessName: 'PCTechGuy Online' });
if (/<!DOCTYPE html>/i.test(html)) ok('output is a full HTML document');
else bad('output is not a full HTML document');
if (/@page\s*\{\s*size:\s*A4/i.test(html)) ok('A4 page size is declared for print');
else bad('no A4 page size declared');
if (/window\.print\(\)/.test(html)) ok('Print / Save as PDF button calls window.print()');
else bad('no print button');
if (/2026-10/.test(html)) ok('the period appears in the report');
else bad('the period is missing');
// injection safety
const xssHtml = buildHandoverHtml({ leads: [{ date: '2026-10-01', status: '<script>alert(1)</script>', leadName: 'x' }], published: [], workforceJobs: [], month: '2026-10' });
if (!/<script>alert/.test(xssHtml) && xssHtml.includes('&lt;script&gt;')) ok('lead status is HTML-escaped (no script injection)');
else bad('HTML injection was not escaped');

// filename
eq(handoverFilename('2026-10'), 'pctg-client-handover-2026-10.html', 'handover filename');

// empty input never throws
try { buildHandoverHtml({}); summariseMonth({}); ok('empty input never throws'); }
catch (e) { bad(`empty input threw: ${e.message}`); }

// structural wiring
const root = process.cwd();
const route = fs.readFileSync(path.join(root, 'src/app/api/owner-portal/handover/route.js'), 'utf8');
if (/buildHandoverHtml/.test(route) && /Content-Type.*text\/html/.test(route)) {
  ok('the route serves the builder output as text/html');
} else bad('the route does not serve the builder output');
const panel = fs.readFileSync(path.join(root, 'src/components/studio/panels/OwnerPortalPanel.js'), 'utf8');
if (/\/api\/owner-portal\/handover/.test(panel)) {
  ok('OwnerPortalPanel links to the handover route');
} else bad('OwnerPortalPanel has no handover link');

console.log('');
if (failures === 0) { console.log('CLIENT HANDOVER PROOF PASSED'); process.exitCode = 0; }
else { console.log(`CLIENT HANDOVER PROOF FAILED — ${failures} problem(s)`); process.exitCode = 1; }
