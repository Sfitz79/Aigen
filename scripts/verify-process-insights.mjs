#!/usr/bin/env node
/**
 * Gate: process insights (R&D finding cc1ee00faf) must be computable from
 * existing records, honest about what is missing, and wired into the portal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { computeProcessInsights } from '../src/lib/processInsights.js';

let failures = 0;
const ok = (msg) => console.log(`  PASS  ${msg}`);
const bad = (msg) => { failures += 1; console.log(`  FAIL  ${msg}`); };
const eq = (a, b, label) => { if (String(a) === String(b)) ok(label); else bad(`${label}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

const now = new Date('2026-10-29T12:00:00.000Z');
const leads = [
  { date: '2026-10-29', status: 'new', leadName: 'A' },
  { date: '2026-10-28', status: 'contacted', leadName: 'B' },
  { date: '2026-10-28', status: 'won', leadName: 'C' },
  { date: '2026-09-01', status: 'new', leadName: 'old' }, // outside window
];
const jobs = [
  { id: 'ideation', name: 'Idea engine', dept: 'Marketing', status: 'done', history: [
    { at: '2026-10-29T10:00:00.000Z', status: 'done' },
    { at: '2026-10-28T10:00:00.000Z', status: 'error' },
  ]},
  { id: 'sweep', name: 'Lead sweep', dept: 'Sales', status: 'done', history: [
    { at: '2026-10-29T09:00:00.000Z', status: 'done' },
  ]},
];

const r = computeProcessInsights({ leads, workforceJobs: jobs, now, windowDays: 14 });
eq(r.leads.total, 4, 'total leads counted');
eq(r.leads.inWindow, 3, '3 leads fall inside the 14-day window');
eq(r.leads.byStatus.new, 2, 'new count reconciles');
eq(r.leads.byStatus.won, 1, 'won count reconciles');
const today = r.leads.byDay.find((d) => d.date === '2026-10-29');
eq(today.count, 1, 'today bucket has 1 lead');

eq(r.agents.totalJobs, 2, 'job count');
eq(r.agents.totalRuns, 3, 'total runs');
eq(r.agents.totalErrors, 1, 'total errors');
eq(r.agents.errorRate, 33, 'error rate 33%');
const ideation = r.agents.perJob.find((j) => j.id === 'ideation');
eq(ideation.runs, 2, 'ideation runs');
eq(ideation.errors, 1, 'ideation errors');
eq(ideation.done, 1, 'ideation done');
eq(ideation.errorRate, 50, 'ideation error rate');

// Honest gap: median is null, not invented.
if (r.medianSweepToQualifiedDays === null) ok('median sweep-to-qualified is null (not invented)');
else bad('median sweep-to-qualified was invented');
if (r.medianSweepToQualifiedNote && /qualified-at timestamp/i.test(r.medianSweepToQualifiedNote)) {
  ok('the note explains the missing qualified-at timestamp');
} else bad('the note does not explain the gap');

// Empty / missing input never throws.
try { computeProcessInsights({}); computeProcessInsights({ leads: null, workforceJobs: null }); ok('empty input never throws'); }
catch (e) { bad(`empty input threw: ${e.message}`); }

// byDay always has windowDays entries.
if (r.leads.byDay.length === 14) ok('byDay has one entry per day in the window');
else bad(`byDay has ${r.leads.byDay.length} entries, expected 14`);

// generatedAt is a valid ISO date.
if (!Number.isNaN(new Date(r.generatedAt).getTime())) ok('generatedAt is a valid ISO timestamp');
else bad('generatedAt is not a valid date');

// --- structural wiring ------------------------------------------------------
const root = process.cwd();
const portalLib = fs.readFileSync(path.join(root, 'src/lib/ownerPortal.js'), 'utf8');
if (/computeProcessInsights/.test(portalLib) && /processInsights:/.test(portalLib)) {
  ok('ownerPortal.js computes and exposes processInsights');
} else bad('ownerPortal.js does not wire processInsights');
const panel = fs.readFileSync(path.join(root, 'src/components/studio/panels/OwnerPortalPanel.js'), 'utf8');
if (/data\?\.processInsights/.test(panel)) {
  ok('OwnerPortalPanel renders the process insights data');
} else bad('OwnerPortalPanel does not render processInsights');

console.log('');
if (failures === 0) { console.log('PROCESS INSIGHTS PROOF PASSED'); process.exitCode = 0; }
else { console.log(`PROCESS INSIGHTS PROOF FAILED — ${failures} problem(s)`); process.exitCode = 1; }
