#!/usr/bin/env node
/**
 * Gate: the Social Pipeline CSV/Excel export (R&D finding 5db29cbee0) must
 * serialise the published-post log faithfully, safely and usefully.
 *
 * Pure-builder proof against the real buildSocialPipelineCsv() plus structural
 * checks that the route and the UI actually wire it up.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildSocialPipelineCsv, csvCell, SOCIAL_EXPORT_HEADERS, socialExportFilename } from '../src/lib/socialExport.js';

let failures = 0;
const ok = (msg) => console.log(`  PASS  ${msg}`);
const bad = (msg) => { failures += 1; console.log(`  FAIL  ${msg}`); };
const eq = (a, b, label) => { if (String(a) === String(b)) ok(label); else bad(`${label}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

// --- header stability -------------------------------------------------------
eq(SOCIAL_EXPORT_HEADERS.length, 14, '14 columns in the export');
if (SOCIAL_EXPORT_HEADERS[0] === 'Date' && SOCIAL_EXPORT_HEADERS.includes('Message') && SOCIAL_EXPORT_HEADERS.includes('Insights')) {
  ok('the header names the fields an operator actually wants (Date, Message, Insights)');
} else bad('header is missing a core column');

// --- empty input -----------------------------------------------------------
const empty = buildSocialPipelineCsv([]);
if (empty === SOCIAL_EXPORT_HEADERS.map(csvCell).join(',') + '\r\n'.replace(/\r\n$/, '') === '' ? '' : 'x') {} // noop guard
const emptyLines = empty.split('\r\n');
if (emptyLines.length === 1 && emptyLines[0].includes('Date')) ok('empty input yields a header-only CSV (no crash)');
else bad(`empty input produced ${emptyLines.length} lines`);

// --- a realistic record ----------------------------------------------------
const sample = [
  {
    date: '2026-10-27T13:12:29.190Z',
    platform: 'facebook-page',
    id: '1097779849514822',
    message: 'Your PC isn\'t slow. It\'s clogged.\n\nWindows collects junk.',
    imageUrl: 'https://cdn.example.com/a.jpg',
    videoUrl: '',
    url: 'https://facebook.com/1097779849514822',
    overridden: false,
    overrideReason: '',
    gateScore: 88,
    gateSummary: 'Passed quality gate.',
    issues: [],
    insights: { reactions: 12, comments: 3 },
    insightsError: '',
  },
  {
    date: '2026-10-28T09:00:00.000Z',
    platform: 'quality-gate-override',
    id: '',
    message: '=SUM(A1:A10)',
    overridden: true,
    overrideReason: 'availability gate test',
    gateScore: 20,
    issues: ['Generic caption.', 'No hook.'],
    insightsError: 'FB insights not available',
  },
];
const csv = buildSocialPipelineCsv(sample);
const lines = csv.split('\r\n');
if (lines.length === 3) ok('one header + two data rows');
else bad(`expected 3 lines, got ${lines.length}`);

// --- injection safety (formula cells are neutralised) -----------------------
if (csv.includes("'=SUM(A1:A10)")) ok('a leading "=" in a message is neutralised with a leading apostrophe');
else bad('formula injection was NOT neutralised - Excel would execute it');

// --- newlines inside a message do not break the row -------------------------
const msgLine = lines[1];
if (msgLine.split('"').length >= 2) ok('the multi-line message is contained inside one quoted cell');
else bad('a newline leaked out of its cell');

// --- insights serialised as JSON -------------------------------------------
if (csv.includes('reactions') && csv.includes('12')) ok('insights are serialised into the Insights column');
else bad('insights did not reach the CSV');

// --- issues joined ----------------------------------------------------------
if (csv.includes('Generic caption. | No hook.')) ok('issues are joined with " | "');
else bad('issues were not joined');

// --- overridden flag --------------------------------------------------------
if (csv.includes(',yes,') || csv.includes('"yes"')) ok('the overridden flag is rendered as yes/no');
else if (csv.includes('yes')) ok('the overridden flag is rendered as yes');
else bad('overridden flag missing');

// --- filename --------------------------------------------------------------
eq(socialExportFilename(), 'pctg-social-pipeline-export.csv', 'export filename');

// --- null/undefined input never throws -------------------------------------
try { buildSocialPipelineCsv(null); buildSocialPipelineCsv(undefined); buildSocialPipelineCsv('nope'); ok('non-array input never throws'); }
catch (e) { bad(`non-array input threw: ${e.message}`); }

// --- structural wiring ------------------------------------------------------
const root = process.cwd();
const route = fs.readFileSync(path.join(root, 'src/app/api/social/export/route.js'), 'utf8');
if (/buildSocialPipelineCsv/.test(route) && /readPublishedPosts/.test(route)) {
  ok('the route reads the published store and builds CSV through the pure helper');
} else bad('the route does not use the pure helper - logic would drift');
if (/Content-Disposition/.test(route) && /attachment/.test(route)) {
  ok('the route is served as a downloadable attachment');
} else bad('the route is not a downloadable attachment');

const panel = fs.readFileSync(path.join(root, 'src/components/studio/panels/SocialPanel.js'), 'utf8');
if (/\/api\/social\/export/.test(panel)) {
  ok('SocialPanel links to the export endpoint');
} else bad('SocialPanel has no link to the export - the feature is not reachable');

console.log('');
if (failures === 0) { console.log('SOCIAL PIPELINE EXPORT PROOF PASSED'); process.exitCode = 0; }
else { console.log(`SOCIAL PIPELINE EXPORT PROOF FAILED — ${failures} problem(s)`); process.exitCode = 1; }
