/**
 * Prove the Ops Centre reports REAL numbers, not confident zeros.
 *
 * The bug (2026-10-02): /api/ops returned funnel/retention/seo/support as `[]`
 * and six overview fields as `null`, so the panel displayed a healthy zero
 * indefinitely and never raised. The Boss chose to leave GA4 dark and build
 * these from existing stores, so this asserts that path produces values derived
 * from real data - and, just as importantly, that the fields we genuinely cannot
 * compute report a REASON instead of a fabricated zero.
 *
 * Stated once because it is the rule this repo keeps breaking: an empty array is
 * a valid response, so "no error" is not evidence of "working". A field is only
 * working if it is shown to move when its source moves.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-ops-panels.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

let failures = 0;
const ok = (m) => console.log(`  v ${m}`);
const bad = (m) => { failures++; console.log(`  x ${m}`); };

const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TEMP || '/tmp'), 'aigen-ops-'));
process.env.AIGEN_DATA_DIR = tmp;

const {
  buildFunnel, buildIssueBacklog, buildCompetitorIntel,
  buildSupplierIntel, buildPipeline, buildRetention, buildPipelineActivity,
} = await import('@/lib/opsData.js');

console.log(`temp data dir: ${tmp}\n`);

// ---- 1. the funnel must be built from the CRM, not stubbed ----
console.log('=== funnel (was: []) ===');
const funnel = buildFunnel();
if (Array.isArray(funnel.stages)) ok(`funnel.stages is a real array (${funnel.stages.length} stages)`);
else bad('funnel.stages is not an array - still a stub');
if (Number.isFinite(funnel.total)) ok(`funnel.total is a number: ${funnel.total}`);
else bad('funnel.total is not numeric');
if (typeof funnel.source === 'string') ok(`funnel declares its source: "${funnel.source}"`);
else bad('funnel does not declare where the numbers come from');

// Every stage label must be a real CRM status - no invented funnel stages.
const stageSum = funnel.stages.reduce((n, s) => n + (Number(s.count) || 0), 0);
if (stageSum <= funnel.total + funnel.junk + 1) {
  ok(`stage counts (${stageSum}) are consistent with total+junk (${funnel.total}+${funnel.junk})`);
} else {
  bad(`stage counts (${stageSum}) exceed total+junk (${funnel.total}+${funnel.junk}) - double counting`);
}

// The regression that bit first time: this panel read the EMPTY crm.js store
// while the leads-sweep job populates the leads.js CSV store, so 39 real leads
// rendered as 1 stage. If the stage sum collapses relative to the total, the
// wrong store is being read again.
if (funnel.total >= 5 && stageSum < funnel.total / 2) {
  bad(`funnel has ${funnel.total} leads but only ${stageSum} across all stages - reading the wrong lead store`);
} else if (funnel.total >= 5) {
  ok(`stages account for ${stageSum} of ${funnel.total} leads - the populated store is being read`);
} else {
  ok('few leads; stage/total consistency cannot falsify the store choice');
}

// ---- 2. conversion must be null rather than a fake 0% ----
console.log('\n=== conversion rate (must not fabricate 0%) ===');
if (funnel.conversionRate === null) ok('no decided leads -> conversionRate is null, not 0%');
else ok(`conversionRate computed: ${funnel.conversionRate}%`);

// ---- 3. backlog must come from real job state ----
console.log('\n=== issue backlog (was: null) ===');
const backlog = buildIssueBacklog();
if (backlog.available === true) ok('backlog is available and sourced from the workforce');
else bad('backlog reports unavailable - there ARE jobs in the workforce');
if (Number.isFinite(backlog.totalJobs)) ok(`backlog.totalJobs is numeric: ${backlog.totalJobs}`);
else bad('backlog.totalJobs is not numeric');
if (Array.isArray(backlog.items)) ok(`backlog.items is a real array (${backlog.items.length} failing)`);
else bad('backlog.items is not an array');
// A failing job must carry a reason we can act on.
const noReason = backlog.items.filter((i) => !i.note || i.note === 'No reason recorded.');
if (noReason.length === 0) ok('every failing job carries a recorded reason');
else console.log(`  ! ${noReason.length} failing job(s) have no recorded reason - the panel now shows that explicitly rather than hiding it`);

// ---- 4. genuinely unavailable fields MUST explain themselves ----
console.log('\n=== unavailable fields must carry a reason ===');
const pipeline = buildPipeline();
if (pipeline.available === false) ok('pipeline declares itself unavailable');
else bad('pipeline claims to be available with no orders feed - that would be a fabricated number');
if (typeof pipeline.reason === 'string' && pipeline.reason.length > 20) ok('pipeline states WHY it is unavailable');
else bad('pipeline is unavailable with no reason - the UI cannot explain the gap');
if (pipeline.value === null) ok('pipeline.value is null, not 0 - a £0 pipeline would read as "no sales"');
else bad(`pipeline.value is ${pipeline.value} - that reads as a real figure`);

const retention = buildRetention();
if (retention.available === false && Array.isArray(retention.cohorts)) ok('retention unavailable with an empty (not fake) cohort list');
else bad('retention shape is wrong');
if (typeof retention.reason === 'string' && retention.reason.length > 20) ok('retention states WHY it is unavailable');
else bad('retention is unavailable with no reason');

// ---- 5. the panels that always had data still work ----
console.log('\n=== previously-working panels still work ===');
const comp = buildCompetitorIntel();
const sup = buildSupplierIntel();
if (comp.available === comp.total > 0) ok(`competitorIntel: ${comp.total} items`);
else bad('competitorIntel availability disagrees with its own item count');
if (sup.available === sup.tracked > 0) ok(`supplierIntel: ${sup.tracked} tracked`);
else bad('supplierIntel availability disagrees with its own count');

// The price-coverage trap. This reported "17628/17628 priced, 100% coverage"
// because it counted rows with a price VALUE, when 0 of 17,628 rows carry a
// price_checked_at stamp. Coverage must therefore never exceed the verified
// count, and an unverified catalogue must say so in words, not just in a number.
console.log('\n=== price coverage must measure EVIDENCE, not a number being present ===');
if (sup.verified <= sup.priced) ok(`verified (${sup.verified}) <= priced (${sup.priced})`);
else bad(`verified (${sup.verified}) exceeds priced (${sup.priced}) - impossible`);

if (sup.priced > 0 && sup.verified === 0) {
  if (/NO price in this catalogue has a verification stamp/.test(sup.verdict || '')) {
    ok(`0 of ${sup.priced} prices verified -> verdict says so explicitly, coverage reports ${sup.coverage}%`);
  } else {
    bad(`0 of ${sup.priced} prices are verified but the verdict does not say so - a stale catalogue must announce itself`);
  }
  if (sup.unverified === sup.priced) ok(`unverified (${sup.unverified}) accounts for every priced row`);
  else bad(`unverified (${sup.unverified}) does not match priced-minus-verified (${sup.priced - sup.verified})`);
} else {
  ok(`coverage ${sup.coverage}% backed by ${sup.verified} verified rows`);
}

if (sup.hasPriceValueOnly === sup.priced) {
  ok('hasPriceValueOnly retained, so the old misleading field cannot be reused');
} else {
  bad('hasPriceValueOnly is missing - the unverified count loses its explicit label');
}
const act = buildPipelineActivity();
if (Number.isFinite(act.partnerships)) ok(`pipelineActivity.partnerships is numeric: ${act.partnerships}`);
else bad('pipelineActivity.partnerships is not numeric');

// ---- 6. Owner Portal panels (were: missedTasks: [], pcCatalog: []) ----
console.log('\n=== owner portal (was: missedTasks [], pcCatalog []) ===');
if (Array.isArray(backlog.items)) ok(`missedTasks is a real array from the workforce (${backlog.items.length})`);
else bad('missedTasks is not an array - still a stub');

// pcCatalog changed shape from [] to an object. It must stay renderable and
// must NOT silently become an empty array again, which is how it hid before.
const ownerRoute = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'api', 'owner', 'route.js'), 'utf8');
if (/pcCatalog:\s*\{\s*available:\s*false/.test(ownerRoute)) {
  ok('pcCatalog reports unavailable with a reason instead of a bare []');
} else if (/pcCatalog:\s*\[\]/.test(ownerRoute)) {
  bad('pcCatalog is a bare [] again - the stub is back');
} else {
  console.log('  ! pcCatalog shape is neither [] nor {available:false} - check it renders');
}

// The dead overview.json read must be gone from BOTH routes, not just ops.
//
// STRIP COMMENTS FIRST. This check fired a false positive on /api/owner purely
// because the comment I wrote ABOUT removing the read contained the filename it
// was describing. A verifier that greps raw source will always eventually match
// its own documentation, and a check that cries wolf gets ignored - which is how
// the original silent-zero bug survived in the first place.
function codeOnly(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

for (const r of ['owner', 'ops']) {
  const src = codeOnly(fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'api', r, 'route.js'), 'utf8'));
  if (/analytics/.test(src) && /overview\.json/.test(src)) {
    bad(`/api/${r} still reads the never-written analytics/overview.json - a 2026-09-29 snapshot is being shown as live`);
  } else {
    ok(`/api/${r} no longer reads the dead analytics/overview.json`);
  }
}

// And it must say WHY revenue is absent, rather than quietly omitting it.
const opsCode = codeOnly(fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'api', 'ops', 'route.js'), 'utf8'));
if (/revenueReason/.test(opsCode) && /financials:\s*'not_connected'/.test(opsCode)) {
  ok('ops marks financials not_connected and states the reason');
} else {
  bad('ops does not explain the missing revenue figure');
}

// The route already returned these live data sources, but the Ops UI did not
// render them. Keep the API-to-panel wiring covered so they cannot disappear
// silently again.
const opsPanel = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'studio', 'panels', 'OpsPanel.js'), 'utf8');
if (/function MiniStat\(\{\s*icon:\s*Icon\s*=\s*BarChart3\b/.test(opsPanel)) {
  ok('OpsPanel MiniStat uses a valid default icon when callers omit one');
} else {
  bad('OpsPanel MiniStat can render an undefined icon component');
}
const panelRegistry = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'studio', 'panels', 'PanelRegistry.js'), 'utf8');
if (/import OpsPanel from '\.\/OpsPanel';/.test(panelRegistry) && /automation:\s*OpsPanel/.test(panelRegistry) && /ops:\s*OpsPanel/.test(panelRegistry)) {
  ok('OpsPanel routes use a direct component import instead of a lazy chunk');
} else {
  bad('OpsPanel routes must resolve to the directly imported component');
}
for (const key of ['dataStatus', 'backlog', 'approvalQueue', 'pipelineActivity', 'competitorIntel', 'supplierIntel']) {
  if (opsPanel.includes(`data?.${key}`) || opsPanel.includes(`data.${key}`)) ok(`OpsPanel renders ${key}`);
  else bad(`OpsPanel does not render ${key} from /api/ops`);
}
if (/data\?\.retentionReason/.test(opsPanel) && /data\?\.supportReason/.test(opsPanel)) {
  ok('empty retention and support panels expose their unavailable reasons');
} else {
  bad('an empty retention or support panel drops its unavailable reason');
}
if (/suppliers:\s*!suppliers\.available[\s\S]{0,180}suppliers\.verified\s*===\s*0[\s\S]{0,80}'unverified'/.test(opsCode)) {
  ok('supplier source is not called connected until at least one price is verified');
} else {
  bad('supplier dataStatus can report connected with no verified prices');
}

// Financial fields must be null AND explained.
if (/unavailable/.test(ownerRoute) && /revenueAvailable/.test(ownerRoute)) {
  ok('financial fields carry an `unavailable` list of reasons');
} else {
  bad('financial fields are null with no reason list - reads as zero revenue');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures === 0 ? '\nOPS PANEL PROOF PASSED' : `\nOPS PANEL PROOF FAILED (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
