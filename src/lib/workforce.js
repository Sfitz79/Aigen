import { getBusinessSales } from './businessSales.js';
import {runDailyProductAdvert} from './catalogueCampaignJob.js';
import { deliveryOutcome } from './workforceDelivery.js';
﻿import fs from 'node:fs';
import path from 'node:path';
import { readLeads, parseLeadRow, updateLead, leadsSummary } from './leads.js';
import { runKeywordSearch } from './leadSearch.js';
import { fetchMarketItems, writeMarket } from './market.js';
import { runAutoCampaign, scheduleCreatorReposts } from './autoPilot.js';
import { sendStaged, stageLeadFromCsv, readOutreachState, autoReplyPublicPosts, primeOutreach } from './outreach.js';
import { generateDueBriefs } from './ownerPortal.js';
import { runIdeation } from './ideation.js';
import { autoMaintain } from './genieSelf.js';
import { runRdScout, ceoReviewFindings, readRdScout } from './rdScout.js';
import { runAllProductQc, productOverview } from './productControl.js';
import { reviewRdWorkforce, runDelegatedRdEngineering } from './rdWorkforce.js';
import { reviewDepartmentWorkload } from './departmentWorkforce.js';
import { runCeoAccountability } from './ceoAccountability.js';
import { runPcbHardwareScout } from './pcbHardwareScout.js';
import { runPcbGamerScout } from './pcbGamerScout.js';
import { runPcbCompetitorScout } from './pcbCompetitorScout.js';
import { runPcbPartsIntelScout } from './pcbPartsIntelScout.js';
import { isPcLead, isUkLead } from './pcIntent.js';
import { runCitationMonitor } from './citationMonitor.js';
import { runEmailScan } from './emailScan.js';
import { runPriceFeedPass, runRetailerRefresh } from './priceFeedAutomation.js';
import { runIgSweep } from './igSweep.js';
import { flushOutreach } from './outreach.js';
import { logLedger, readGoals } from './workers.js';
import { orgChart, readOrg } from './orgHierarchy.js';
import { resourceGovernorTick } from './resourceGovernor.js';
import { gateSelfTest } from './gateSelfTest.js';
import { CONFIG, dataFile } from './config.js';
import { makeDurable } from './durable.js';
import { recordEvent } from './store.js';
import { readGenieState } from './genieState.js';

// These are MUTABLE runtime state. process.cwd() (/var/task) is READ-ONLY on
// Vercel serverless, so writing here threw EROFS and made /api/workforce 500.
// dataFile() routes to /tmp/aigen-local on Vercel and .local locally.
const STATE_FILE = () => dataFile('workforce.json');
const PLAN_FILE = () => dataFile('workforce-plan.md');

// Any job still marked "running" for longer than this is assumed to be a stale
// lock left by a process that died mid-run, and is retried on the next tick.
const STALE_RUN_MS = 60 * 60 * 1000; // 1 hour  heavy ComfyUI jobs can run for minutes.

/**
 * The real probe lives in systemProbe.js.
 *
 * It used to live here as a single PowerShell script calling Win32_CimInstance
 * and user32.dll, which cannot work in the Linux container aigen runs in -
 * measured 2026-10-06 as "spawn powershell.exe ENOENT", silently cached as a
 * set of zeros, and made the governor believe the machine was permanently
 * idle. It now branches on process.platform, and a total failure reports
 * ok:false rather than looking like a healthy idle box.
 *
 * @see ./systemProbe.js
 */
import { probeSystem as probeSystemImpl } from './systemProbe.js';

export { resetProbeCache, hasForegroundCapability } from './systemProbe.js';

export async function probeSystem(opts = {}) {
  return probeSystemImpl(opts);
}

/* ------------------------------------------------------------------ */
/* Gaming detection + mode                                             */
/* ------------------------------------------------------------------ */

const GAME_PROCESSES = new Set([
  // Actual games (common exe names, no extension)
  'cs2', 'csgo', 'counter-strike', 'valorant', 'fortnite', 'fortniteclient', 'warzone', 'cod',
  'modernwarfare', 'mw3', 'mwii', 'mwiii', 'bo6', 'blackops', 'blackops6', 'apex', 'apexlegends',
  'titanfall2', 'eldenring', 'cyberpunk2077', 'gta5', 'gtav', 'rdr2', 'reddeadredemption2',
  'dota2', 'dota', 'leagueoflegends', 'league', 'overwatch', 'overwatch2', 'rust', 'ark',
  'dayz', 'tarkov', 'escapefromtarkov', 'minecraft', 'terraria', 'stardewvalley', 'hoi4',
  'hearts of iron4', 'civ6', 'civ7', 'civilization', 'rocketleague', 'pubg', 'halo',
  'destiny2', 'warframe', 'pathofexile', 'poe2', 'wow', 'worldofwarcraft', 'wowclassic',
  'ffxiv', 'finalfantasyxiv', 'monsterhunter', 'monsterhunterwilds', 'helldivers2', 'gmod',
  'garrysmod', 'factorio', 'satisfactory', 'valheim', 'palworld', 'enshrouded', 'hogwartslegacy',
  'bg3', 'baldursgate3', 'starfield', 'starcitizen', 'elitedangerous', 'nms', 'no mans sky',
  'rimworld', 'vampiresurvivors', 'hades', 'hades2', 'hollowknight', 'subnautica', 'conanexiles',
  'newworld', 'lostark', 'guildwars2', 'planetside2', 'eveonline', 'genshinimpact', 'genshin',
  'honkaistarrail', 'starrail', 'zzz', 'zenless', 'wutheringwaves', 'wuwa', 'celeste', 'tunic',
  'outerwilds', 'towerunite', 'recroom', 'vrchat', 'beat saber', 'beatsaber', 'bonelab', 'boneworks',
  'half-life', 'halflife', 'left4dead', 'left4dead2', 'portal2', 'portal', 'teamfortress2', 'tf2',
  'rocket', 'carxstreet', 'assettocorsa', 'acc', 'dirt', 'f12024', 'f124', 'forza', 'forzahorizon',
  'forzamotorsport', 'nfs', 'needforspeed', 'minecraftwindows', 'minecraftlauncher', 'stellarcis',
  // Launchers / storefronts (foreground = treat as gaming so we don't thrash during play sessions)
  'steam', 'steamwebhelper', 'epicgameslauncher', 'battlenet', 'battle.net', 'blizzard', 'origin',
  'eaapp', 'goggalaxy', 'ubisoftconnect', 'ubisoft', 'playnite', 'heroiclauncher', 'lutris',
]);

export function isGameProcess(name) {
  return GAME_PROCESSES.has(String(name || '').toLowerCase().replace(/\.exe$/i, '').trim());
}

/* ------------------------------------------------------------------ */
/* Unattended window 00:00-09:00                                       */
/*                                                                       */
/* Boss instruction 2026-10-04: automated work runs ONLY between 00:00 and   */
/* 09:00, because the machine is not being used then. Inside that window    */
/* every agent, manager and worker stays 100% ACTIVE with zero idle - the    */
/* resource governor and the CPU probe must not throttle it. Outside the      */
/* window the Boss runs what he wants manually, so ordinary ticks idle.      */
/*                                                                       */
/* The CEO is the deliberate exception: it keeps hourly check-ins running    */
/* around the clock (self-improvement, SEO/citation stats, analysis), because*/
/* it is running the business rather than occupying the machine. CEO jobs are */
/* marked ceoOnly and are exempt from the window gate.                      */
/*                                                                       */
/* A job that needs an authorisation no agent holds (the Boss attaches the    */
/* image, supplies credentials, or presses Approve) is marked needsBoss. It   */
/* is SKIPPED inside the window and reported, so an unattended night never    */
/* posts anything the Boss has not seen. The Boss runs those by hand.        */
/*                                                                       */
const UNATTENDED_WINDOW = { startHour: 0, endHour: 9 };

// Overridable for testing and for a different schedule without a code edit.
export function windowHours() {
  const raw = String(process.env.WORKFORCE_WINDOW || '').trim();
  if (raw) {
    const m = raw.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
    if (m) return { startHour: Number(m[1]), endHour: Number(m[2]) };
  }
  return UNATTENDED_WINDOW;
}

// Local wall-clock hour, which is the clock the Boss lives by.
function localHour(date = new Date()) {
  return date.getHours();
}

export function inUnattendedWindow(date = new Date()) {
  const { startHour, endHour } = windowHours();
  const h = localHour(date);
  // Wrapping window support (e.g. 22-06), so this is not hardcoded to 0-9.
  if (startHour === endHour) return true;
  return startHour < endHour
    ? h >= startHour && h < endHour
    : h >= startHour || h < endHour;
}

export function decideMode(probe, prevMode, streak, now = new Date()) {
  // FIRST, before any probe or game detection. The whole point of the window is
  // that the machine is free, so a foreground app or a CPU spike from an
  // unattended browser must not be able to talk us back down to idle/gaming.
  if (inUnattendedWindow(now)) {
    const w = windowHours();
    return {
      mode: 'unattended',
      reason: `unattended window ${String(w.startHour).padStart(2, '0')}:00-${String(w.endHour).padStart(2, '0')}:00 - full throughput, no throttling`,
    };
  }
  // A PROBE THAT FAILED IS NOT AN IDLE MACHINE. Fail closed.
  //
  // Measured 2026-10-06: inside the Linux container the probe could not spawn
  // powershell.exe, the old catch returned zeros, and `cpu < 15` turned "I could
  // not measure anything" into "the machine is quiet". The workforce then sat in
  // idle indefinitely and every mode-based decision downstream was made on
  // invented numbers.
  //
  // Unknown must never be treated as idle. When the probe did not run, the only
  // honest answer is 'active' - the machine is presumed busy - so the governor
  // throttles rather than letting the Boss get throttled mid-game, and the mode
  // reason states plainly that this is ignorance rather than a measurement.
  if (probe.ok === false || probe.stale === true || probe.cpuPct == null) {
    return {
      mode: 'active',
      reason: `system probe unavailable (${probe.error || 'no reading'}) - assuming busy, not idle`,
    };
  }

  const fg = String(probe.foreground || '').toLowerCase();
  const topNames = (probe.top || []).map((t) => String(t.name || '').toLowerCase());

  // Foreground detection only exists on a Windows desktop session. Where it is
  // unsupported it is null, and the game-process branch below still works via
  // `top`, so gaming is still detected - just by process name rather than focus.
  if (fg && isGameProcess(fg)) {
    return { mode: 'gaming', reason: `foreground app '${fg}' is a game / launcher` };
  }
  const hotGame = topNames.find((n) => isGameProcess(n) && !n.startsWith('steamwebhelper'));
  if (hotGame && (Number(probe.cpuPct) || 0) >= 15) {
    return { mode: 'gaming', reason: `'${hotGame}' is active at ${probe.cpuPct}% CPU` };
  }
  if (prevMode === 'gaming' && streak < 2) {
    return { mode: 'gaming', reason: 'game recently active  holding low-power mode' };
  }
  const cpu = Number(probe.cpuPct) || 0;
  if (cpu < 15) return { mode: 'idle', reason: `CPU at ${cpu}% - quiet` };
  return { mode: 'active', reason: `CPU at ${cpu}% - owner busy` };
}

/* ------------------------------------------------------------------ */
/* Job definitions                                                     */
/* ------------------------------------------------------------------ */

async function runLeadsSweep() {
  const res = await runKeywordSearch();
  const parts = [];
  const blockers = Object.entries(res.bySource || {}).filter(([, source]) => source.enabled && (source.configured === false || source.error)).map(([name, source]) => name + ': ' + (source.error || source.note || 'Connection unavailable.'));
  if (!Object.values(res.bySource || {}).some((source) => source.enabled)) blockers.push('No lead sources are enabled.');
  for (const [name, b] of Object.entries(res.bySource || {})) {
    if (!b.enabled) continue;
    parts.push(`${name}: ${b.candidates} match(es) / ${b.scanned} scanned`);
    if (b.note) parts.push(name + ": " + b.note);
    if (b.error) parts.push(`${name} error: ${b.error}`);
  }
  const note = parts.length
    ? `Keyword sweep: scanned ${res.scanned} post(s)  ${res.filed} new lead(s) filed. [${parts.join('  ')}]`
    : 'Keyword sweep: nothing scanned (no sources enabled).';
  return { status: blockers.length ? (res.scanned > 0 ? 'partial' : 'blocked') : res.filed ? 'ok' : 'done', scanned: res.scanned, saved: res.filed, blockers, error: blockers.join(' | ') || undefined, note };
}

async function runMarketPulse() {
  const items = await fetchMarketItems();
  writeMarket({ items, brief: null, pulledAt: new Date().toISOString() });
  const deals = items.filter((i) => i.stockNote || i.price).length;
  return {
    status: 'ok',
    items: items.length,
    deals,
    note: `Refreshed market pulse: ${items.length} PC-relevant item(s), ${deals} with price/stock signals.`,
  };
}

async function runSelfPlan() {
  const rdWorkforce = await reviewRdWorkforce();
  const departmentWorkforce = await reviewDepartmentWorkload();
  await primeOutreach();
  const plan = [];
  const leads = leadsSummary();
  const outreach = readOutreachState().items || [];
  const due = Array.isArray(leads.dueFollowups) ? leads.dueFollowups.length : 0;
  const sent = outreach.filter((item) => item.status === 'sent').length;
  const sales = await getBusinessSales();
  plan.push(...sales.targets.map(({ label, target, cadence, current, reason }) => label + ': ' + target + ' per ' + cadence + '. ' + (current == null ? 'Progress unmeasured. ' + reason : current + ' confirmed.')));
  for (const [source, result] of Object.entries(sales.sources)) {
    if (result.status !== 'verified') plan.push('Sales source ' + source + ': ' + result.status + '. ' + result.reason);
  }
  plan.push('Sales follow-up: ' + due + ' due; ' + sent + ' outreach deliveries recorded.');
  if (due > 0 && !sent) plan.push('Priority for Sales: work the eligible queue, record actual delivery, and escalate unavailable or restricted channels.');

  const genieState = readGenieState();
  const workforce = readState();
  const jobRecords = workforceJobsWithMeta(workforce);
  const nextRuns = workforceNextRuns(workforce);
  const accountability = await runCeoAccountability({
    jobs: JOB_DEFS.map(job => {
      const record = jobRecords[job.id] || jobRecord(job);
      const next = Date.parse(nextRuns[job.id]?.nextRunAt);
      const unattended = workforce.mode === 'unattended';
      const autoEligible = !job.bossTriggeredOnly && hourWindowAllows(job) &&
        (job.externalSchedule || ((unattended || job.allowedModes.includes(workforce.mode || 'idle')) &&
          (job.ceoOnly || unattended || job.alwaysWhenOpen) && !(job.wakingHoursOnly && unattended) && !(job.needsBoss && unattended)));
      return { ...record, requiresManualStart: !!job.bossTriggeredOnly, needsBoss: !!job.needsBoss,
        overdue: autoEligible && Number.isFinite(next) && Date.now() - next > 60 * 60000 };
    }),
    savedWork: genieState, rdWorkforce, salesTargets: sales.targets,
  });
  plan.push(`CEO ownership review: ${accountability.ownedWork}/${accountability.openWork} open work items owned, ${accountability.overdue} overdue for follow-up, ${accountability.staffingDecisions} staffing decisions with the CEO.`);
  const focus = genieState.currentFocus || {};
  const queued = genieState.queuedTasks || [];
  const active = genieState.activeTasks || [];
  if (active.length) plan.push(`Active: ${active.map((t) => t.title).join('; ')}`);
  if (queued.length) plan.push(`Queued: ${queued.slice(0, 5).map((t) => t.title).join('; ')}`);
  if (focus.nextStep) plan.push(`Next step: ${focus.nextStep}`);
  const autopilot = (() => {
    try {
      return JSON.parse(fs.readFileSync(dataFile('auto-pilot.json'), 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      return {};
    }
  })();
  if (autopilot.lastTopic) {
    const topic = Array.isArray(autopilot.lastTopic) ? autopilot.lastTopic.join(', ') : String(autopilot.lastTopic);
    plan.push(`Last campaign topic: ${topic.slice(0, 120)}`);
  }
  plan.push('Priorities: sell PCs + brand (P1), PCTG Optimizer licences (P2), Crimson OS B2B (P3).');
  plan.push('Remember: verify facts, use GBP (never $), UK English, protect the 100% 5-star reputation.');

  const md = [
    '# Workforce planning note',
    `Generated: ${new Date().toISOString()}`,
    '',
    ...plan.map((line) => `- ${line}`),
    '',
    '> Written by the autopilot during low-activity windows. Use this to keep the next shift focused.',
  ].join('\n');
  fs.mkdirSync(path.dirname(PLAN_FILE()), { recursive: true });
  fs.writeFileSync(PLAN_FILE(), md, 'utf8');
  return {
    status: sales.complete ? 'ok' : 'partial', targets: sales.targets, salesSources: sales.sources, followupsDue: due, outreachRecorded: sent, rdWorkforce, departmentWorkforce, accountability,
    note: `CEO reviewed ${accountability.departmentReviews.length} departments and ${accountability.functions.length} functions. ${accountability.ownedWork}/${accountability.openWork} work items owned, ${accountability.overdue} overdue, ${accountability.staffingDecisions} CEO staffing decisions. R&D: ${rdWorkforce.open} open, ${rdWorkforce.assigned} delegated. Sales: ${sales.targets.filter(t => t.current != null).length}/3 measured, ${due} follow-ups due.`,
  };
}

async function runAutoCampaignJob({ force = false } = {}) {
  const result = await runAutoCampaign({ force: !!force, publishNow: true });
  if (result.ran === false) {
    return { status: 'skipped', note: result.reason || 'Not due yet.' };
  }
  if (result.status === 'error') return { status: 'error', note: result.reason, errors: result.batchErrors };
  const publishedOk = (result.published || []).filter((p) => p.ok).length;
  return {
    status: 'ok',
    published: publishedOk,
    scheduled: result.scheduledCount || 0,
    note: result.reason || `Auto-campaign done (${publishedOk} published, ${result.scheduledCount || 0} scheduled).`,
  };
}

async function runCreatorRepostJob() {
  const result = await scheduleCreatorReposts();
  if (result.ran === false) return { status: 'skipped', note: result.reason || 'No new creator items.' };
  return { status: 'ok', scheduled: (result.created || []).length, note: result.reason || `${result.created?.length || 0} repost(s) scheduled.` };
}

  async function runStageLeads() {
    // Read scored leads from CSV and stage outreach for high-value ones (score >= 60, status=new).
    // Only stage leads we haven't already pitched ?" dedup via outbox to field.
    //
    // primeOutreach() is required, not cosmetic. readOutreachState() falls back to
    // an ephemeral per-instance file when the durable outbox is not primed, which on
    // Vercel is EMPTY. That makes existingKeys empty, so the dedup below passes and
    // this stages outreach to customers who have ALREADY been pitched - duplicate
    // contact with real people, on an autonomous job, with no human watching.
    // Measured 2026-10-01; the outbox holds 50 ready items that this job could not see.
    await primeOutreach();
    const { leads: rows } = readLeads();
    if (!rows.length) return { status: 'ok', staged: 0, note: 'No leads in CSV yet.' };

    const outbox = readOutreachState();
  const existingKeys = new Set((outbox.items || []).map((it) => it.to));
  let staged = 0;
  let skippedNoise = 0;
  let skippedNonUk = 0;
  let replyBlocker = '';
  const STAGE_LIMIT = 5; // max per tick to avoid LLM spam

  for (let i = 0; i < rows.length && staged < STAGE_LIMIT; i++) {
    const lead = parseLeadRow(rows[i]);
    if (lead.status !== 'new') continue;
    const score = Number(lead.score) || 0;
    if (score < 60) continue;
    if (!isPcLead(lead)) { skippedNoise++; continue; }
    const ukCheck = isUkLead(lead);
    if (!ukCheck.uk) { skippedNonUk++; continue; }

    // Dedup: don't stage if we already have a pitch for this URL or lead name.
    const dedupKey = lead.url || lead.leadName || '';
    if (existingKeys.has(dedupKey)) continue;

    try {
      const result = await stageLeadFromCsv(lead);
      if (result.ok) {
        if (result.duplicate && result.item?.status !== 'ready') continue;
        existingKeys.add(dedupKey);
        staged++;
        // Mark as staged in the CSV so we don't re-process it.
        updateLead(i, { status: 'staged', followup: new Date().toISOString() });
      } else if (lead.platform === 'reddit') {
        replyBlocker = result.error || 'A Reddit reply could not be prepared.';
      }
    } catch {
      // Skip  don't let one bad lead block the rest.
    }
  }

  const noteParts = [];
  if (staged) noteParts.push(`staged ${staged} high-score UK PC lead(s)`);
  if (skippedNoise) noteParts.push(`skipped ${skippedNoise} non-PC noise`);
  if (skippedNonUk) noteParts.push(`skipped ${skippedNonUk} non-UK lead(s)`);
  if (replyBlocker) noteParts.push('Reddit draft blocked: ' + replyBlocker);
  return {
    status: replyBlocker && !staged ? 'blocked' : 'ok',
    staged,
    skippedNoise,
    note: noteParts.length
      ? `Stage leads: ${noteParts.join('; ')}.`
      : 'No new high-score leads to stage (all already staged or below threshold).',
  };
}

async function runOutreachSend() {
  const result = await sendStaged();
  const comments = await autoReplyPublicPosts();
  const parts = [];
  if (result.attempted) parts.push(`auto-sent ${result.sent}/${result.attempted} staged DM/email(s)`);
  if (comments.posted) parts.push(`auto-posted ${comments.posted} intro comment(s)`);
  if (comments.notConnected) parts.push(`${comments.notConnected} intro comment(s) staged, Reddit not connected`);
  if (comments.parked) parts.push(`${comments.parked} Reddit reply draft(s) awaiting review`);
  if (comments.errored) parts.push(`${comments.errored} comment(s) failed`);
  return {
    status: 'ok',
    attempted: result.attempted || 0,
    sent: result.sent || 0,
    commentsPosted: comments.posted || 0,
    commentsParked: comments.parked || 0,
    note: parts.length
      ? `Outreach: ${parts.join('; ')}.`
      : 'No staged outreach to send right now.',
  };
}

async function runPartnershipPrep() {
  const { readPartnerships, updatePartnership } = await import('./partnerships');
  const st = readPartnerships();
  const targets = (st.partners || []).filter((p) => p.status === 'new');
  // Don't spam all of them in one tick  do one per tick so the funnel is steady.
  const target = targets[0];
  if (!target) {
    return { status: 'ok', prepared: 0, note: 'No untouched partnership targets left  all are in the funnel.' };
  }
  updatePartnership(target.id, { status: 'prepared' });
  return {
    status: 'ok',
    prepared: 1,
    note: `Prepared outreach for "${target.name}" - next step: send the generated copy (see /api/partnerships).`,
  };
}

const STANDUP_FILE = () => dataFile('org-standup.md');

/**
 * Company-wide per-department standup. Reads the org (orgHierarchy), the live
 * workforce job records (.local/workforce.json) and the goal ledger, then
 * writes a plain-markdown briefing to .local/org-standup.md. Light, no LLM.
 */
export function deptStandup() {
  const org = readOrg();
  const chart = orgChart();
  const goals = readGoals() || [];
  const st = readState();
  const mode = st.mode || 'idle';

  const openTasks = org.tasks.filter((t) => t.status !== 'done');
  const activeGoals = goals.filter((g) => g.status === 'active');
  const openByDept = {};
  for (const t of openTasks) openByDept[t.deptId || ''] = (openByDept[t.deptId || ''] || 0) + 1;
  const goalsByDept = {};
  for (const g of goals) if (g.dept) goalsByDept[g.dept] = g;

  const deptJobs = {};
  const officeJobs = [];
  const deptNames = new Set(org.departments.map((d) => d.name));
  for (const job of JOB_DEFS) {
    const rec = st.jobs?.[job.id];
    const last = Number(rec?.lastRunAtMs || 0);
    const entry = {
      id: job.id,
      name: job.name,
      status: rec?.status || 'idle',
      lastRunAt: last ? new Date(last).toISOString() : null,
      note: (rec?.note || '').slice(0, 120),
    };
    const tag = job.dept || 'Genie office';
    if (!deptNames.has(tag)) officeJobs.push(entry);
    else (deptJobs[tag] = deptJobs[tag] || []).push(entry);
  }

  const lines = [];
  lines.push(`# Company standup - ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`);
  lines.push('');
  lines.push(`Mode: ${mode}  Org: ${chart.totals.departments} departments, ${chart.totals.members} members  ${openTasks.length} open task(s)  ${goals.length} goal(s) (${activeGoals.length} active).`);
  lines.push('');

  const headName = {};
  for (const m of org.members) if (m.level === 'senior') headName[m.deptId || ''] = m.name;

  for (const d of org.departments) {
    const team = org.members.filter((m) => m.deptId === d.id);
    const managers = team.filter((m) => m.level === 'manager');
    const workers = team.filter((m) => m.level !== 'manager');
    const open = openByDept[d.id] || 0;
    const goal = goals.find((g) => g.dept === d.name || g.dept === d.id);
    const jobs = deptJobs[d.name] || [];
    lines.push(`## ${d.name}`);
    lines.push(`Head: ${headName[d.id] || '(vacant)'}  team ${team.length} (${managers.length} manager(s), ${workers.length} worker(s))`);
    if (open) lines.push(`Open tasks: ${open}`);
    if (goal) lines.push(`Goal: [${goal.priority}] ${goal.goal}  ${goal.current}/${goal.target ?? 'n/a'} ${goal.metric}  ${goal.status}${goal.deadline ? ` (by ${goal.deadline})` : ''}`);
    if (jobs.length) {
      lines.push(`Jobs: ${jobs.map((j) => `${j.name} [${j.status}]${j.lastRunAt ? ' last ' + j.lastRunAt.slice(11, 16) : ''}`).join('  ')}`);
    }
    lines.push('');
  }

  if (officeJobs.length) {
    lines.push(`## Genie office (owner reporting)`);
    lines.push(`Jobs: ${officeJobs.map((j) => `${j.name} [${j.status}]${j.lastRunAt ? ' last ' + j.lastRunAt.slice(11, 16) : ''}`).join('  ')}`);
    lines.push('');
  }

  const text = lines.join('\n');
  try {
    fs.mkdirSync(path.dirname(STANDUP_FILE()), { recursive: true });
    fs.writeFileSync(STANDUP_FILE(), text, 'utf8');
  } catch (err) {
    console.warn('[workforce] failed to write standup:', err?.message);
  }
  logLedger({ kind: 'org', action: 'standup', deptCount: chart.totals.departments, tasksOpen: openTasks.length });
  return {
    status: 'ok',
    deptCount: chart.totals.departments,
    members: chart.totals.members,
    openTasks: openTasks.length,
    activeGoals: activeGoals.length,
    text,
  };
}

const JOB_DEFS = [
  {
    id: 'leads-sweep',
    alwaysWhenOpen: true,
    name: 'Keyword lead sweep',
    desc: 'Run the keyword search engine across RSS deal feeds, Reddit, X and Facebook group feeds; score + file UK/Eire PC leads.',
    icon: 'Users',
    dept: 'Sales',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 45, active: 60, gaming: 20 },
    run: runLeadsSweep,
  },
  {
    id: 'stage-leads',
    alwaysWhenOpen: true,
    name: 'Stage scored leads',
    desc: 'Turn high-score CSV leads (score >= 60, status=new) into outreach pitches for manual follow-up.',
    icon: 'Inbox',
    dept: 'Sales',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 45, active: 60, gaming: 20 },
    run: runStageLeads,
  },
  {
    id: 'email-scan',
    name: 'Email inbox scan',
    desc: 'Scan unread inbox messages for buyer-intent leads and auto-reply with a tailored pitch or build quote.',
    icon: 'Mail',
    dept: 'Sales',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 30, active: 45, gaming: 20 },
    run: runEmailScan,
  },
  {
    id: 'price-feed-import',
    name: 'Supplier price-feed import',
    desc: 'Check the configured supplier senders daily for price-feed attachments or file links, atomically replace the matching feed files, run the PcBuilder importer, then refresh Aigen catalogue knowledge. Deny by default on sender AND filename.',
    icon: 'Paperclip',
    dept: 'Operations',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 1440, active: 1440, gaming: 1440, unattended: 1440 },
    startHour: 7,
    endHour: 12,
    timezone: 'Europe/London',
    run: runPriceFeedPass,
  },
  {
    id: 'retailer-price-refresh',
    name: 'Evening retailer / Byparr refresh',
    desc: 'Every evening at 21:00 UK, refresh retailer and PCPartPicker live prices through Byparr, then refresh the Aigen catalogue knowledge snapshot.',
    icon: 'Truck',
    dept: 'Operations',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 1440, active: 1440, gaming: 1440, unattended: 1440 },
    startHour: Number(CONFIG.retailerRefreshHour) || 21,
    endHour: Math.min(23, (Number(CONFIG.retailerRefreshHour) || 21) + 2),
    timezone: String(CONFIG.retailerRefreshTimezone || 'Europe/London'),
    run: runRetailerRefresh,
  },
  {
    id: 'ig-comment-sweep',
    name: 'Instagram comment sweep',
    desc: 'Mine recent comments on our IG posts for UK/Eire buying-intent leads.',
    icon: 'Instagram',
    dept: 'Sales',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 60, active: 90, gaming: 30 },
    run: runIgSweep,
  },
  {
    id: 'market-pulse',
    name: 'Market pulse refresh',
    desc: 'Refresh deal-board + builder-community signals for the Market tab.',
    icon: 'Activity',
    dept: 'Research & Intelligence',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 240, active: 360, gaming: 120 },
    run: runMarketPulse,
  },
  {
    id: 'rd-scout',
    name: 'R&D scout',
    desc: '24/7 research & development: rotate deep-dives (Aigen, PCTG Optimizer, Crimson OS, AI Builder, charity Optimizer) for design/layout/function/feature improvements, plus market-gap scouting. Every run feeds new suggestions to the Genie CEO as the executive gate before engineering approval.',
    icon: 'FlaskConical',
    dept: 'Research & Intelligence',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 240, active: 360, gaming: 180 },
    run: async () => {
      const r = await runRdScout();
      const review = await ceoReviewFindings({ limit: 12 });
      return { status: r.status, ...r, ceoReview: review, note: `${r.note} ${review.note}` };
    },
  },
  {
    id: 'product-qc',
    name: 'Product QC & health sweep',
    desc: 'Runs real e2e/QC checks across every product (Aigen, AI Builder, Optimizer Pro/Crimson Core, Crimson OS landing, charity Optimizer): entry files, JSON validity, node --check / php -l syntax, Laravel artisan boot, structure/navigation & feature inventory, git state. Verifies code, navigation and feature sets edition-over-edition.',
    icon: 'ShieldCheck',
    dept: 'Engineering',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 360, active: 480, gaming: 240 },
    run: async () => {
      const r = await runAllProductQc();
      return { status: r.status, ...r, note: r.note };
    },
  },
  {
    id: 'citation-monitor',
    name: 'AI citation monitor',
    desc: 'Probes the AI engines (Gemini web-grounded + model knowledge, ChatGPT when keyed) with buyer-intent UK searches and logs every time PCTechGuy is recommended/cited  the only real measure of AI visibility (GSC has no AI Overviews API). Rotates queries to respect free-tier quota.',
    icon: 'Sparkles',
    dept: 'SEO / AEO',
    ceoOnly: true,
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 360, active: 480, gaming: 240 },
    run: async () => {
      const r = await runCitationMonitor();
      return { status: r.status, ...r, note: r.note };
    },
  },
  {
    id: 'app-engineer',
    name: 'App Engineer (R&D  code)',
    desc: 'Autonomously implements CEO-approved R&D findings as verified code changes across all products: generates a patch guided by the CEO executive directive, applies it to a real product file, verifies syntax (node --check / php -l), backs up + rolls back on any failure. Only findings with explicit CEO sign-off are implemented.',
    icon: 'Wrench',
    dept: 'Engineering',
    allowedModes: ['idle', 'active', 'unattended'],
    intervals: { idle: 240, active: 360 },
    run: async () => {
      const r = await runDelegatedRdEngineering();
      const overview = productOverview();
      const healthy = overview.filter((p) => p.ok).length;
      return { status: r.status, ...r, note: `${r.note} Products now QC-verified: ${healthy}/${overview.length}.` };
    },
  },
  {
    id: 'pcb-hardware-scout',
    name: 'AI Builder hardware scout',
    desc: 'UK component street prices, verified price-to-performance picks, compatibility facts and reliability notes for the AI Builder catalogue.',
    icon: 'Cpu',
    dept: 'Research & Intelligence',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 360, active: 480, gaming: 360 },
    run: runPcbHardwareScout,
  },
  {
    id: 'pcb-gamer-scout',
    name: 'AI Builder gamer scout',
    desc: 'Deep-dives game titles: min/rec requirements, which platform a title runs best on, known issues and optimal system/in-game settings  feeds the AI Builder FPS panel and the PCTG Optimizer game presets.',
    icon: 'Gamepad2',
    dept: 'Research & Intelligence',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 480, active: 600, gaming: 360 },
    run: runPcbGamerScout,
  },
  {
    id: 'pcb-competitor-scout',
    name: 'AI Builder competitor scout',
    desc: 'Monitors rival UK PC builders/configurators: build tools, pricing models, warranty, delivery and services  records why pctechguy.app differs and any good ideas worth borrowing.',
    icon: 'Search',
    dept: 'Research & Intelligence',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 600, active: 720, gaming: 480 },
    run: runPcbCompetitorScout,
  },
  {
    id: 'pcb-parts-intel',
    name: 'AI Builder parts-intel scout',
    desc: 'Catalogue product knowledge: part availability/supersession, brand price-to-performance and reliability notes, plus true-to-product visual traits for the build mockup image generator.',
    icon: 'Boxes',
    dept: 'Research & Intelligence',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 600, active: 720, gaming: 480 },
    run: runPcbPartsIntelScout,
  },
  {
    id: 'self-plan',
    name: 'CEO sales and operations review',
    desc: 'Review sales targets, follow-up delivery and current work around the clock.',
    icon: 'Brain',
    dept: 'Genie office',
    ceoOnly: true,
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 45, active: 60, gaming: 30 },
    run: runSelfPlan,
  },
  {
    id:'catalogue-product-advert',
    name:'Daily product advert',
    desc:'Create one real product image advert, current caption and exact purchase link each London day, using existing imagery and CPU rendering. Save it in Marketing Drafts for review; no GPU window or automatic publication.',
    dept:'Marketing',alwaysWhenOpen:true,allowedModes:['idle','active','unattended'],intervals:{idle:60,active:90,unattended:60},
    run:runDailyProductAdvert,
  },
  {
    id: 'auto-campaign',
    name: 'Auto-campaign',
    desc: 'Create marketing copy drafts during the content window. Owner supplies and approves images later; draft creation does not need owner presence.',
    icon: 'Megaphone',
    dept: 'Marketing',
    needsBoss: false,
    allowedModes: ['idle', 'active', 'unattended'],
    intervals: { idle: 360, active: 480 },
    run: runAutoCampaignJob,
  },
  {
    id: 'creator-repost',
    name: 'Creator reposts',
    desc: 'Schedule credit-only reposts of new creator feed items (Linus/Jayz/Gamer Meld) into the daily cadence. Light: text only, once per item.',
    icon: 'Repeat',
    dept: 'Marketing',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 720, active: 1080, gaming: 720 },
    run: runCreatorRepostJob,
  },
  {
    id: 'outreach-send',
    name: 'Outreach auto-send',
    desc: 'Send staged buyer-intent outreach (WhatsApp/Messenger where configured). Light.',
    icon: 'Send',
    dept: 'Sales',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 10, active: 20, gaming: 12 },
    run: runOutreachSend,
  },
  {
    id: 'partnership-prep',
    name: 'Partnership scout',
    desc: 'Move untouched partnership/funding targets into the funnel one per tick. Light.',
    icon: 'Handshake',
    dept: 'Finance',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 45, active: 60, gaming: 30 },
    run: runPartnershipPrep,
  },
  {
    id: 'owner-brief',
    name: 'Owner Portal briefs',
    desc: 'Generate the 9am morning and 7pm evening briefs when their time arrives. Light.', 
    icon: 'Crown',
    dept: 'Owner Portal',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 10, active: 15, gaming: 10 },
    run: async () => {
      const generated = generateDueBriefs();
      return {
        status: 'ok',
        generated,
        note: generated.length
          ? `Owner brief check: ${generated.map((g) => `${g.kind} ${g.generated ? 'generated' : 'cached'}`).join(', ')}.`
          : 'Owner brief check: nothing due right now.',
      };
    },
  },
  {
    id: 'ideation',
    name: 'Idea engine',
    desc: 'INVENT once an hour, every hour: campaigns, content angles, app improvements and learning topics from live market/competitor/calendar/brain signals. Never standby.',
    icon: 'Lightbulb',
    dept: 'Marketing',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 120, active: 240, gaming: 60 },
    run: runIdeation,
  },
  {
    id: 'gate-selftest',
    name: 'System gate self-test',
    desc: 'Hourly gate self-test, regime-aware. Waking hours (09:00-23:59): game detection, hysteresis, idle/active modes, governor not stuck engaged. Unattended (00:00-09:00): window precedence over game detection, fastest-interval selection, authority flags. Only the governing regime is asserted; the other is reported as skipped, never as passed. Never engages the governor (that would throttle the Boss live).',
    icon: 'ShieldCheck',
    dept: 'Genie office',
    ceoOnly: true,
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 60, active: 60, gaming: 60, unattended: 60 },
    run: async () => {
      const r = gateSelfTest();
      // A gate failure is reported as a FAILURE, not smoothed into a note: a gate
      // that quietly stopped working is how the workforce ends up throttling a
      // game, or idling a free machine, for a week with nothing visibly wrong.
      if (!r.ok) logLedger({ kind: 'gate', action: 'selftest-failed', failed: r.failed });
      return { status: r.ok ? 'ok' : 'error', ...r };
    },
  },
  {
    id:'learning-refresh',name:'Knowledge and improvement reports',dept:'Training & Onboarding',
    desc:'Refresh model knowledge, research and app-improvement reports without applying source-code changes. The original source-writing self-improvement job remains manual-only.',
    ceoOnly:true,alwaysWhenOpen:true,allowedModes:['idle','active','unattended'],intervals:{idle:360,active:480,unattended:360},
    run:async(opts={})=>{
      const result=await autoMaintain({force:opts.force===true,applyChanges:false});
      return {status:'ok',...result,reportOnly:true,sourceChanges:0,note:'Report-only learning: '+(result.modelIntel.ran?String(result.modelIntel.fetched||0)+' model source(s) fetched':'models '+result.modelIntel.skipped)+'; '+(result.research.ran?String(result.research.learned||0)+' research item(s) learned':'research '+result.research.skipped)+'; '+(result.review.ran?String(result.review.suggested||0)+' improvement suggestion(s)':'review '+result.review.skipped)+'. No source-code changes were applied.'};
    },
  },
  {
    id: 'self-improve',
    name: 'Self-improvement / learning',
    desc: 'Runs the AI + web learning loop: model intel, rotating web research (docs/), and automatic app review with auto-applied fixes. Drives continuous app improvement.',
    icon: 'Brain',
    dept: 'Training & Onboarding',
    ceoOnly: true,
    wakingHoursOnly: true,
    bossTriggeredOnly: true,
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 360, active: 480, gaming: 180 },
    run: async (opts = {}) => {
      // Consent is taken from `force`, which ONLY runSingleJob / the Boss's
      // "run everything" sets. The job is bossTriggeredOnly so a tick can never
      // reach this line, and requiring opts.force as well means that even if the
      // gate were bypassed the write would still be refused - two independent
      // barriers rather than one flag.
      const bossRanIt = opts.force === true;
      const r = await autoMaintain({ force: false, applyChanges: bossRanIt });
      const parts = [];
      if (r.modelIntel.ran) parts.push(`models: ${r.modelIntel.modelCount ?? 'ok'}`);
      else parts.push('models: not due');
      if (r.research.ran) parts.push(`research: "${r.research.topic || ''}"`);
      else parts.push(r.research.skipped ? `research: ${r.research.skipped}` : 'research: skipped');
      if (r.review.ran) parts.push(`app-review: applied ${r.review.applied ?? 0}/${r.review.suggested ?? 0} of ${r.review.suggested ?? 0} suggestion(s)`);
      else parts.push(`app-review: ${r.review.skipped || 'skipped'}`);
      return { status: 'ok', ...r, note: `Self-improve: ${parts.join('  ')}.` };
    },
  },
  {
    id: 'dept-standup',
    name: 'Department standup',
    desc: 'Refresh the company-wide per-department standup (org chart + workforce job state + goals) for the owner and the Genie. Light.',
    icon: 'Briefcase',
    dept: 'Owner Portal',
    allowedModes: ['idle', 'active', 'gaming', 'unattended'],
    intervals: { idle: 20, active: 30, gaming: 20 },
    run: async () => {
      const s = deptStandup();
      return { status: 'ok', ...s, note: `Standup refreshed: ${s.deptCount} departments  ${s.members} members  ${s.openTasks} open tasks.` };
    },
  },
];

// Exported for the gate self-test only. It runs the REAL job definitions and the
// REAL gate functions rather than a copy, because a duplicated predicate is a
// test that passes while the shipped code quietly breaks. Declared AFTER the
// array, since const is not hoisted for initialisation (TDZ).
export const JOB_DEFS_FOR_TESTS = JOB_DEFS;

// Unattended takes the FASTEST interval the job declares rather than a fixed
// one. Picking the fastest matters: inside the window a job that waits on a
// 60-minute slack is a job that idles on a machine nobody is using.
// Capped at 5 minutes so a heavy job cannot spin a hot loop all night.
export function intervalFor(job, mode) {
  const table = job.intervals || {};
  if (mode === 'unattended') {
    const fastest = Math.min(
      ...Object.values(table)
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v) && v > 0)
    );
    return Math.max(5, Number.isFinite(fastest) ? fastest : 15);
  }
  return Math.max(5, Number(table[mode] || table.idle || 60));
}

/**
 * Optional per-job clock window. Used by the price-feed jobs so they run once
 * in the morning and once in the evening, in UK time, even when the workforce
 * ticks every couple of minutes. A missed window is caught on the next tick
 * inside it; a forced run ignores the gate.
 */
function hourWindowAllows(job, now = new Date()) {
  if (job.startHour == null && job.endHour == null) return true;
  let hour;
  try {
    hour = Number(new Intl.DateTimeFormat('en-GB', {
      timeZone: job.timezone || 'Europe/London',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(now));
  } catch {
    return true;
  }
  if (!Number.isFinite(hour)) return true;
  const start = Number(job.startHour ?? 0);
  const end = Number(job.endHour ?? 23);
  return start <= end ? (hour >= start && hour <= end) : (hour >= start || hour <= end);
}

// The machine's visible plan: when each job last ran and when it will next run,
// so "is it doing anything?" is answerable at a glance.
export function workforceNextRuns(st = readState()) {
  const mode = st.mode || 'idle';
  const inWindow = inUnattendedWindow();
  const out = {};
  for (const job of JOB_DEFS) {
    const rec = st.jobs?.[job.id];
    const last = Number(rec?.lastRunAtMs || 0);
    const spanMs = intervalFor(job, mode) * 60000;
    out[job.id] = {
      name: job.name,
      dept: job.dept || null,
      lastRunAt: last ? new Date(last).toISOString() : null,
      nextRunAt: last ? new Date(last + spanMs).toISOString() : null,
      inMinutes: last ? Math.max(0, Math.round((last + spanMs - Date.now()) / 60000)) : null,
      allowedInThisMode: job.allowedModes.includes(mode),
      unattendedNow: inWindow,
      ceoOnly: !!job.ceoOnly,
      wakingHoursOnly: !!job.wakingHoursOnly,
      bossTriggeredOnly: !!job.bossTriggeredOnly,
      needsBoss: !!job.needsBoss,
    };
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* State persistence                                                   */
/* ------------------------------------------------------------------ */

function readStateLocal() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

function writeStateLocal(st) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(st, null, 2), 'utf8');
  } catch {}
}

/*
 * DURABLE STATE, measured on the deployed app 2026-10-01 before this change:
 *   /api/workforce -> mode:"idle", modeReason:"Not measured yet.", lastTickAt:null,
 *                     tickCount:0, jobs:{}
 * Not because the company is idle. CRON_SECRET is set (the cron route returns
 * 401 Unauthorised, not 503), so Vercel's daily cron does fire - but the tick's
 * memory went to dataFile() = /tmp, which is wiped on every cold start. So the
 * workforce forgot everything it had ever done: every job's lastRunAt, every
 * error, every mode decision, tickCount permanently 0.
 *
 * THAT IS THE DANGEROUS PART, and it is why priming is not optional here. The
 * tick does readState() -> mutate -> writeState(). If it read an unprimed cache
 * it would read {} (the wiped local file), run a job, and write back a state
 * document with an empty job history - overwriting the good copy in Neon. So
 * primeWorkforce() is awaited INSIDE runWorkforceTick and runSingleJob, before
 * the first read, and flushWorkforce() after the last write. A tick that cannot
 * reach the database keeps the old file behaviour rather than blanking the state.
 */
const durableWorkforce = makeDurable({
  key: 'workforce',
  readLocal: readStateLocal,
  writeLocal: writeStateLocal,
  seed: () => ({}),
});

/** Load the durable tick state into memory. Await before any read or write. */
export const primeWorkforce = () => durableWorkforce.prime();

/** Await the queued durable write. Call after a mutation. */
export const flushWorkforce = () => durableWorkforce.flush();

function readState() {
  return durableWorkforce.read() || {};
}

function writeState(st) {
  durableWorkforce.write(st);
}

function jobRecord(job) {
  return {
    id: job.id,
    name: job.name,
    desc: job.desc,
    dept: job.dept || null,
    allowedModes: job.allowedModes,
    status: 'idle',
    lastRunAt: null,
    lastRunAtMs: 0,
    lastResult: null,
    history: [],
  };
}

// Merge the live JOB_DEFS metadata (name/desc/dept) into the stored job records,
// so records persisted before a metadata change still report the correct dept.
export function workforceJobsWithMeta(st = readState()) {
  const records = st.jobs || {};
  for (const job of JOB_DEFS) {
    const rec = records[job.id];
    if (rec) {
      rec.name = job.name;
      rec.desc = job.desc;
      rec.dept = job.dept || null;
      rec.allowedModes = job.allowedModes;
      rec.requiresManualStart=!!job.bossTriggeredOnly;
      const finding = job.id === 'app-engineer' ? readRdScout().findings?.find((item) => item.id === rec.lastResult?.findingId) : null;
      rec.delivery=deliveryOutcome(job.id,rec.lastResult,finding);
    }
  }
  return records;
}

function pushHistory(rec, entry) {
  rec.history = [entry, ...(rec.history || [])].slice(0, 8);
}

/**
 * THE BUSY GUARD - AND WHY IT IS A TIMED LEASE, NOT A BOOLEAN.
 *
 * MEASURED 2026-10-08, not inferred. The workforce went silent at 18:54:32 and every
 * subsequent call answered `busy: true` with tickCount frozen at 1829:
 *
 *     20:00:36  busy=True  tickCount=1829  lastTick=2026-10-08T18:54:32.870Z
 *     20:01:36  busy=True  tickCount=1829  lastTick=2026-10-08T18:54:32.870Z
 *
 * The mechanism: `busy` is module state, set true on entry and cleared only in the
 * `finally`. On a serverless runtime the function can be FROZEN at any await point,
 * not just aborted. A frozen instance keeps its module scope, so if it thaws between
 * ticks, `finally` has still never run, `busy` is still true, and runWorkforceTick
 * returns `{ busy: true }` on line 909 - before touching anything. The guard was
 * doing exactly what it was written to do, protecting a tick that no longer exists,
 * and the whole company was locked out behind it.
 *
 * The fix is to make the guard expire. A tick cannot legitimately outlive its own
 * budget, so a lease that outlived budgetMs + slack describes a tick that is gone.
 *
 * TWO PROPERTIES MATTER HERE:
 *   - it EXPIRES, so a frozen-then-thawed instance recovers on its own with no
 *     deploy, no restart and no manual unlock;
 *   - it FAILS OPEN, deliberately. A stale lease must let work proceed, because the
 *     cost of a false "not busy" is two concurrent ticks (both of which are
 *     idempotent, interval-gated and budget-capped), whereas a false "busy" is what
 *     silently killed all 22 jobs for over an hour with a reassuring green heartbeat.
 *     The heartbeat kept logging `ok=True` throughout, because a refusal is a
 *     successful request - which is precisely why this could not be seen from outside.
 */
let busy = false;
let busySinceMs = 0;

/** How long a lease may outlive its own budget before it is treated as abandoned. */
const BUSY_LEASE_SLACK_MS = 60000;

/**
 * The budget a tick is allowed to consume. Mirrors the tick's own default so the lease
 * expires shortly after a maximum-length tick would have ended.
 */
function busyLeaseMs() {
  // PCTG_BUSY_LEASE_MS exists so the expiry path can be tested without waiting out a
  // real budget - an untestable recovery path is exactly the kind that rots. It is a
  // floor-guarded override, so setting it too low cannot make the guard toothless
  // during a genuinely long tick.
  const override = Number(process.env.PCTG_BUSY_LEASE_MS || 0);
  if (Number.isFinite(override) && override >= 1000) return override;
  const budget = Math.max(5000, Number(process.env.WORKFORCE_TICK_BUDGET_MS || 200000));
  return budget + BUSY_LEASE_SLACK_MS;
}

/** True only while a genuinely live tick holds the guard. */
export function isWorkforceBusy() {
  if (!busy) return false;
  const ageMs = Date.now() - busySinceMs;
  if (ageMs > busyLeaseMs()) {
    // Expired. Logged rather than silently cleared: a lease that expires means a tick
    // was frozen or killed mid-flight, and that is worth seeing in the ledger.
    busy = false;
    busySinceMs = 0;
    console.warn(
      `[workforce] busy lease expired after ${Math.round(ageMs / 1000)}s without a finally - a previous tick was frozen or killed. Guard released.`
    );
    return false;
  }
  return true;
}

/** Release the guard. Called from `finally` on every exit path. */
function releaseBusy() {
  busy = false;
  busySinceMs = 0;
}

/* ------------------------------------------------------------------ */
/* Tick                                                                */
/* ------------------------------------------------------------------ */

export async function runWorkforceTick({ force = false, budgetMs: requestedBudgetMs = 0 } = {}) {
  // isWorkforceBusy() rather than the raw flag, so an EXPIRED lease from a tick that
  // was frozen mid-flight cannot lock out every future tick on this warm instance.
  if (isWorkforceBusy()) return { busy: true, ok: false };
  busy = true;
  busySinceMs = Date.now();
  const started = Date.now();
  try {
    // Before ANY read. Without this the tick reads the wiped local file, sees {},
    // and writes that back - destroying the job history it was about to extend.
    await primeWorkforce();
    // noCache on every tick, deliberately. The shared probe cache has a 15s TTL
    // and the tick itself runs at a 60s cadence, so a cached value could be up to
    // a full tick stale - and while it was cached, a FAILED probe was served to
    // every decision in this function. Measured 2026-10-06: the probe had been
    // failing with "spawn powershell.exe ENOENT" inside the Linux container, yet
    // the tick reported "CPU at 0% - quiet" and sat in idle indefinitely, because
    // a total failure used to be indistinguishable from a genuinely idle machine.
    const probe = await probeSystem({ noCache: true });
    const st = readState();
    const prevMode = st.mode || 'idle';
    const streak = Number(st.modeStreak || 0);
    const decision = decideMode(probe, prevMode, streak);
    const mode = decision.mode;
    // Best-effort gaming resource governor: when the workforce clock decides
    // `gaming` (fullscreen game / launcher foreground, or a hot game process)
    // the governor throttles OUR side of the machine only  worker, Ollama and
    // ComfyUI drop to BelowNormal priority with a leaner CPU affinity, plus an
    // optional GPU clock clamp (nvidia-smi). It is a no-op unless
    // PCTG_GOVERNOR=1, and it never touches the game itself.
    // The governor throttles our side of the machine (worker, Ollama, ComfyUI) to
    // BelowNormal. That is exactly right during `gaming` and exactly wrong inside
    // the unattended window, where the machine is free and should run flat out.
    const governor = await resourceGovernorTick(mode === 'unattended' ? 'active' : mode).catch(() => null);
    if (governor && (governor.active !== undefined)) logLedger({ kind: 'governor', action: mode === 'gaming' ? 'engage' : 'release', mode });
const jobs = st.jobs || {};
  const ran = [];
  /*
   * WALL-CLOCK BUDGET.
   *
   * Found by measuring, not by reading: this loop has 22 jobs, several of them
   * LLM- and web-heavy (rd-scout does a web search plus a model call, plus
   * product-qc, citation-monitor, ideation, self-improve, app-engineer). They
   * run SEQUENTIALLY, so a tick that finds many jobs due runs for minutes. On
   * Vercel the function is killed at maxDuration and the caller gets no
   * response at all - the cron endpoint simply times out, and the GitHub
   * heartbeat reports a failure that looks like a network problem rather than
   * "this job set cannot finish in one invocation".
   *
   * So the tick now stops before its deadline and SAYS what it deferred. Jobs
   * left undone stay due, so the next tick picks them up. Nothing is lost and
   * nothing silently disappears: the deferred list is returned and recorded.
   */
  const budgetMs = Math.max(
    5000,
    Number(requestedBudgetMs || process.env.WORKFORCE_TICK_BUDGET_MS || 200000)
  );
  const tickStart = Date.now();
  const deferred = [];
  // WHY A JOB WAS DEFERRED IS RECORDED PER JOB, AND THE SUMMARY MUST AGREE WITH IT.
  //
  // Measured 2026-10-08 at 20:15, outside the 00:00-09:00 unattended window. The tick
  // returned 21 deferrals - all of them 'outside the unattended window' - and then
  // summarised itself as:
  //
  //   "21 job(s) were due but deferred - this tick ran 0 job(s) and used its
  //    180000ms budget."
  //
  // finishedInMs was 138. The budget was barely touched; nothing was starved by time.
  // The summary named the wrong cause for every single deferral, which is precisely
  // the message a person reads while asking "why is nothing running?". The honest
  // cause was already in `deferred[].why` and was simply being overwritten.
  const deferredByBudget = () => deferred.filter((d) => d.why === 'tick time budget spent').length;
  // Leave room to write state and return before the platform kills us.
  const RESERVE_MS = 8000;
  const deadline = tickStart + budgetMs - RESERVE_MS;

  const ceoFirst = [...JOB_DEFS.filter(job => job.id === 'self-plan'), ...JOB_DEFS.filter(job => job.id !== 'self-plan')];
  for (const job of ceoFirst) {
    if (job.externalSchedule) continue;
    // Checked before starting the NEXT job, never mid-job: killing a job halfway
    // would leave its record stuck in 'running' and its partial work unwritten.
    if (Date.now() >= deadline) {
      deferred.push({ id: job.id, name: job.name, why: 'tick time budget spent' });
      continue;
    }
    const rec = jobs[job.id] || jobRecord(job);
      jobs[job.id] = rec;
      // Keep stored record metadata in sync with the live definitions (job
      // records persist across code changes).
      rec.id = job.id;
      rec.name = job.name;
      rec.desc = job.desc;
      rec.allowedModes = job.allowedModes;
      rec.requiresManualStart=!!job.bossTriggeredOnly;
      rec.delivery=deliveryOutcome(job.id,rec.lastResult);
      // A forced tick runs EVERY job regardless of mode  the Boss's "run the
      // whole business now" button. Normal ticks still respect mode gating.
      const isWindow = mode === 'unattended';
      // Authority gate first. A job the Boss must authorise (attach an image,
      // supply credentials, press Approve) must NEVER be auto-run unattended:
      // the point of the night is that nothing ships unseen. Reported, not
      // silently dropped, so the Boss gets a list of what he needs to do.
      if (!force && job.needsBoss && isWindow) {
        deferred.push({ id: job.id, name: job.name, why: 'needs Boss authorisation - run manually outside the automated hours' });
        continue;
      }
      // The CEO keeps working around the clock; everything else waits for the
      // window (or for the Boss to force it). This is what makes the daytime
      // tick a near no-op by design rather than by accident.
      //
      // wakingHoursOnly is the exception the Boss asked for (2026-10-04): a heavy
      // CEO job that MUTATES the codebase must not run at 03:00 with nobody
      // watching. self-improve calls reviewApp({ apply: 'auto' }), so it rewrites
      // source unattended - the highest blast radius in the whole schedule.
      // Read-only CEO work (monitoring, the gate self-test) still runs overnight,
      // because a monitor that sleeps cannot report anything.
      const modeAllows = isWindow ? true : job.allowedModes.includes(mode);
      let windowAllows = job.ceoOnly ? true : (isWindow || job.alwaysWhenOpen);
      if (!force && job.wakingHoursOnly && isWindow) windowAllows = false;
      // bossTriggeredOnly: never runs on a tick at all, in any regime. Only the
      // Boss's per-job button (runSingleJob) or "run everything" can start it.
      // This is where self-improve ended up after it was found that the real
      // auto-apply path was the genieSelf background timer, not this job - the
      // write is now behind consent in genieSelf AND the job is button-only, so
      // there are two independent barriers rather than one schedule flag.
      if (!force && job.bossTriggeredOnly) {
        deferred.push({ id: job.id, name: job.name, why: 'Boss-triggered only - run it from the panel when you want it' });
        continue;
      }
      if (!force && !hourWindowAllows(job)) {
        deferred.push({
          id: job.id,
          name: job.name,
          why: `outside scheduled hour window ${job.startHour}:00-${job.endHour}:00 ${job.timezone || 'Europe/London'}`,
        });
        continue;
      }
      if (!force && !(modeAllows && windowAllows)) {
        if (!job.ceoOnly) {
          deferred.push({ id: job.id, name: job.name, why: 'outside the unattended window - Boss runs this manually' });
        }
        continue;
      }
      const dueMs = intervalFor(job, mode) * 60000;
      const elapsed = Date.now() - Number(rec.lastRunAtMs || 0);
      if (!force && elapsed < dueMs) continue;

      // Recover jobs left stuck in 'running' by a prior process that died
      // mid-run: if the run started over STALE_RUN_MS ago (or never recorded a
      // completed run), clear the lock so the job can be retried on this tick.
      if (rec.status === 'running') {
        const startedAt = Number(rec.runStartedAtMs || rec.lastRunAtMs || 0);
        const runningFor = Date.now() - startedAt;
        if (startedAt <= 0 || runningFor > STALE_RUN_MS) {
          rec.status = 'idle';
          rec.stuckRecoveredAt = new Date().toISOString();
          rec.lastNote = 'Recovered from a stale "running" lock left by a previous process crash  retrying now.';
          logLedger({ kind: 'workforce', action: 'recover-stuck', job: job.id });
        } else {
          continue;
        }
      }

      rec.status = 'running';
      rec.runStartedAtMs = Date.now();
      if (force) rec.forcedAt = new Date().toISOString();
      writeState({ ...st, mode, modeStreak: mode === prevMode ? streak + 1 : 0, jobs });

      // Symmetric with the flush below: the jobs' synchronous outbox reads must
      // see the durable copy, not the empty local seed, or they decide against
      // an empty queue and stage duplicates.
      await primeOutreach();

      let result;
      try {
        result = await job.run();
        // Jobs mutate the outbox (email-scan stages items and re-runs the quality
        // gate, ig-sweep stages items). Their writes are queued durably, so the
        // tick must await them - flushWorkforce() below only covers THIS file.
        // Without this the job reports success and the sales pipeline is lost on
        // the next cold start.
        await flushOutreach();
        rec.status = 'done';
        rec.lastResult = result;
        rec.lastNote = result.note || '';
      } catch (error) {
        result = { status: 'error', error: String(error?.message || error).slice(0, 300) };
        rec.status = 'error';
        rec.lastResult = result;
        rec.lastNote = result.note || result.error || '';
      }
      rec.lastRunAt = new Date().toISOString();
      rec.lastRunAtMs = Date.now();
      rec.runStartedAtMs = 0;
      pushHistory(rec, {
        at: rec.lastRunAt,
        mode,
        status: rec.status,
        note: rec.lastNote,
      });
      ran.push({ id: job.id, status: rec.status, note: rec.lastNote });
    }

    st.jobs = jobs;
    st.mode = mode;
    st.modeReason = decision.reason;
    st.modeStreak = mode === prevMode ? streak + 1 : 0;
    st.modeChangedAt = mode === prevMode && st.modeChangedAt ? st.modeChangedAt : new Date().toISOString();
    st.probe = probe;
    st.lastTickAt = new Date().toISOString();
    st.tickCount = Number(st.tickCount || 0) + 1;
    writeState(st);

    // Awaited, not fire-and-forget: Vercel freezes the lambda as soon as the
    // response is returned, which would kill an in-flight query and lose the
    // tick. Reported so a caller can see the tick was NOT remembered.
    const persisted = await flushWorkforce();

    // The audit trail was an empty table: store.js documents app_events as "who
    // changed what, when" and nothing wrote to it. Job NAMES and outcomes only -
    // never lead names, phones or message text.
    await recordEvent('workforce.tick', {
      mode,
      ran: ran.length,
      failed: ran.filter((r) => r.status === 'error').length,
      deferred: deferred.length,
      tickCount: st.tickCount,
      persisted: persisted.ok,
      ...(persisted.ok ? {} : { error: persisted.error }),
});

    return {
      ok: true,
        mode,
        modeReason: decision.reason,
        probe,
        tickCount: st.tickCount,
        ran,
        // Jobs that were due but not started, because the tick hit its budget.
        // Reported rather than dropped: they remain due, so the next tick runs
        // them, and a caller can see that a tick did not do everything.
        deferred,
        budgetMs,
        finishedInMs: Date.now() - started,
        persisted: persisted.ok,
        ...(persisted.ok ? {} : { persistenceError: persisted.error }),
        ...(deferred.length
          ? {
              deferredNote: deferredSummary(deferred, deferredByBudget(), ran.length, budgetMs),
            }
          : {}),
      };
  } catch (error) {
    return { ok: false, error: String(error?.message || error).slice(0, 300) };
  } finally {
    releaseBusy();
    // Even on the error path: jobs write their "running" state before running, so
    // something is usually queued. Letting it go would leave a job marked running
    // with no trace, which the stale-lock recovery would then have to clean up.
    await flushWorkforce();
  }
}

/**
 * SUMMARISE DEFERRALS USING THE CAUSES THAT ARE ACTUALLY RECORDED.
 *
 * The old single sentence asserted the budget was spent no matter what, so a tick
 * blocked purely by the unattended-window gate reported a time problem. Grouped by
 * cause instead, and the budget is only mentioned when the budget really was the
 * reason - which is the only case where that sentence was ever true.
 */
function deferredSummary(deferred, budgetCount, ranCount, budgetMs) {
  const counts = new Map();
  for (const d of deferred) counts.set(d.why, (counts.get(d.why) || 0) + 1);
  const parts = [...counts.entries()].map(([why, n]) => `${n} ${why}`);
  const tail = ranCount === 0
    ? 'Nothing ran this tick.'
    : `${ranCount} job(s) ran.`;
  const budgetClause = budgetCount > 0
    ? ` ${budgetCount} of them were stopped by the ${budgetMs}ms tick budget and stay due for the next tick.`
    : ' None were stopped by the tick budget.';
  return `${deferred.length} job(s) were due but deferred - ${parts.join('; ')}.${tail}${budgetClause}`;
}

export function readWorkforceState() {
  const state=readState();
  return {...state,jobs:workforceJobsWithMeta(state)};
}

export async function runSingleJob(jobId) {
  const job = JOB_DEFS.find((j) => j.id === jobId);
  if (!job) return { ok: false, error: `Unknown job "${jobId}".` };

  // Same reason as the tick: this writes state, so it must read the durable copy
  // first rather than the local file.
  await primeWorkforce();
  const st = readState();
  const jobs = st.jobs || {};
  const rec = jobs[job.id] || jobRecord(job);
  jobs[job.id] = rec;

  rec.status = 'running';
  rec.runStartedAtMs = Date.now();
  rec.forcedAt = new Date().toISOString();
  writeState({ ...st, jobs });

  await primeOutreach();

  let result;
  try {
    result = await job.run({ force: true });
    // Same reason as the tick: the job's outbox writes must be awaited here.
    await flushOutreach();
    rec.status = 'done';
    rec.lastResult = result;
    rec.lastNote = result?.note || '';
  } catch (error) {
    result = { status: 'error', error: String(error?.message || error).slice(0, 300) };
    rec.status = 'error';
    rec.lastResult = result;
    rec.lastNote = result?.note || result?.error || '';
  }
  rec.lastRunAt = new Date().toISOString();
  rec.lastRunAtMs = Date.now();
  rec.runStartedAtMs = 0;
  pushHistory(rec, {
    at: rec.lastRunAt,
    mode: st.mode || 'idle',
    status: rec.status,
    note: rec.lastNote,
  });
  st.jobs = jobs;
  writeState(st);
  const persisted = await flushWorkforce();
  await recordEvent('workforce.job', {
    jobId,
    status: rec.status,
    forced: true,
    persisted: persisted.ok,
    ...(persisted.ok ? {} : { error: persisted.error }),
  });

  return {
    // FIXED 2026-10-04. This returned `ok: true` even when the job itself had
    // failed or crashed (rec.status === 'error'), and even when the run could not
    // be saved. The panel treats `ok: false` as "show the error", so a crashed
    // job came back as a success and the panel just reloaded - the button spun,
    // nothing visibly failed, and the card silently went to status 'error'.
    // `ok` now means "the request completed AND the job succeeded"; `status` and
    // `lastNote` still describe the job exactly as before.
    ok: rec.status !== 'error' && persisted.ok,
    jobId,
    status: rec.status,
    result,
    lastNote: rec.lastNote,
    persisted: persisted.ok,
    ...(rec.status === 'error' ? { error: result?.error || rec.lastNote || 'Job failed' } : {}),
    ...(persisted.ok ? {} : { persistenceError: persisted.error }),
  };
}
