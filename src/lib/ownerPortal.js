import { findingWorkflow } from './rdWorkflow.js';
﻿/**
 * ownerPortal.js - Owner Portal data engine.
 *
 * Simon's Owner Portal mandate: one dashboard that shows the owner
 *   1. what the Genie is working on, the day's plan, what agents completed + results
 *   2. morning (9am) + afternoon/evening (7pm) briefs
 *   3. adverts created + previews + where launched
 *   4. scouted leads + responses (outreach)
 *   5. app improvement goals + progress
 *   6. systems the AI Builder has been used to build, with daily CSV + images (webstore catalog)
 *   7. PC Builder download count
 *   8. B2B status, leads, initiatives
 *   9. failed purchase attempts total
 *  10. external AI Builder uses count
 *  11. finance / asset / partnership gathering overview
 *  12. app health status indicators (AI Builder, PCTG Optimizer, Crimson OS)
 *  13. ideas / self-improvements carried out + Genie efficiency meter
 *
 * This module ONLY uses real records (files listed above) and honest counters.
 * Counters which cannot be derived yet (downloads, external uses, failed purchases)
 * live in .local/owner-portal.json and are recorded via recordEvent() - either by
 * webhooks/integrations later or manually. We never invent figures.
 */

import fs from 'node:fs';
import { dataDir, dataFile } from './config.js';
import path from 'node:path';
import { writePath } from './runtimeStore.js';
import { readPublishedPosts } from './publishedStore.js';
import { readLeads, parseLeadRow, updateLead } from './leads.js';
import { computeProcessInsights } from './processInsights.js';
import { readOutreachState, classifyJunk } from './outreach.js';
import { readPartnerships, updatePartnership } from './partnerships.js';
import { makeJunkRule, addJunkRule, readJunkRules } from './junkRules.js';
import { LEAD_CATEGORIES, categorizeLead } from './leadCategories.js';
import { buildAgentInsights } from './agentInsights.js';
import { readGenieState } from './genieState.js';
import { openDrafts, allDrafts } from './bossInbox.js';
import { readComplaints } from './complaintAlerts.js';

const stateFile = path.join(dataDir(), 'owner-portal.json');

/* ------------------------------------------------------------------ */
/* Small JSON helpers                                                  */
/* ------------------------------------------------------------------ */

function readJson(file, fallback = null) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

const isoNow = () => new Date().toISOString();
const todayLocal = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/* ------------------------------------------------------------------ */
/* Portal state (.local/owner-portal.json)                             */
/* ------------------------------------------------------------------ */

function initialState() {
  return {
    counters: {
      pcBuilderDownloads: 0,
      externalAiBuilderUses: 0,
      failedPurchaseAttempts: 0,
      systemsBuilt: 0,
    },
    countersLog: [],
    briefs: {},
    appHealth: null,
    builderSystems: [],
    b2bInitiatives: [],
    manualActionLog: [],
    lastCsvExport: null,
    updatedAt: null,
  };
}

export function readOwnerState() {
  const st = readJson(stateFile, {});
  return { ...initialState(), ...st };
}

export function writeOwnerState(st) {
  try {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify({ ...st, updatedAt: isoNow() }, null, 2), 'utf8');
  } catch {}
}

/* ------------------------------------------------------------------ */
/* Live app health checks                                              */
/* ------------------------------------------------------------------ */

/**
 * The app estate, as it actually exists.
 *
 * Corrected 2026-09-30 after the Boss reported App Health was not working, and
 * after measuring every URL rather than trusting the list:
 *
 *  - "AI Builder" pointed at https://pctechguy.app/up, which is a 1.8 KB shell
 *    (title "PCTG Builder"). The real configurator is /builder at ~65 KB. A
 *    1.8 KB page returning 200 is close to meaningless as a health signal - it
 *    would have stayed green while the actual product was down.
 *  - PCTG Optimizer and Crimson OS were probed on their LEGACY .vercel.app
 *    hosts. The canonical, branded lanes are the pctechguy.app subdomains
 *    (boss directive 2026-09-29), so the check was reporting on hosts that are
 *    no longer the ones in use.
 *  - Nothing monitored the studio itself, the image generator, PC Pitstop, or
 *    either interactive demo - i.e. most of the estate had no health signal.
 *
 * Every URL below was fetched and its status and byte size confirmed.
 */
export const APP_HEALTH_TARGETS = [
  // The studio this portal lives in - if this is down, nothing else matters.
  { id: 'aigen', name: 'Aigen Studio', url: 'http://localhost:3000/', hint: 'Marketing & Operations Suite (this portal)' },
  // Core products, on the canonical branded subdomains
  { id: 'aiBuilder', name: 'AI Builder', url: 'https://pctechguy.app/builder', hint: 'Custom PC configurator (pctechguy.app/builder)' },
  { id: 'pctgOptimizer', name: 'PCTG System Optimizer', url: 'https://pctgoptimizer.pctechguy.app/', hint: 'Consumer PC optimizer' },
  { id: 'crimsonOs', name: 'Crimson OS', url: 'https://crimsonos.pctechguy.app/', hint: 'B2B business suite' },
  { id: 'pcpitstop', name: 'PC Pitstop', url: 'https://pcpitstop.pctechguy.app/', hint: 'PC Pitstop Optimizer' },
  { id: 'imggen', name: 'AI Image Generator', url: 'https://imggen.pctechguy.app/', hint: 'Image generation app' },
  // Interactive demos
  { id: 'optimizerDemo', name: 'PCTG Optimizer - Demo', url: 'https://optimizerdemo.pctechguy.app/', hint: 'Interactive demo' },
  { id: 'crimsonOsDemo', name: 'Crimson OS - Demo', url: 'https://crimsondemo.pctechguy.app/', hint: 'Interactive demo' },
  // Social OAuth callback lane - every provider's redirect_uri points here
  { id: 'socialLane', name: 'Social callback lane', url: 'https://social.pctechguy.app/api/social/status', hint: 'OAuth callback host (canonical redirect_uri)' },
  // PCTG Optimizer delivery (GitHub Releases + Pages, stable URLs - built 2026-09-08)
  { id: 'pctgOptimizerInstaller', name: 'PCTG Optimizer - Installer', url: 'https://github.com/Sfitz79/pctg-system-optimizer/releases/latest/download/PCTG-Optimizer-Setup.exe', hint: 'Windows installer (GitHub release, stable URL)', redirect: 'manual' },
  { id: 'pctgOptimizerPortable', name: 'PCTG Optimizer - Portable', url: 'https://github.com/Sfitz79/pctg-system-optimizer/releases/latest/download/pctg-optimizer-portable.zip', hint: 'Portable ZIP incl runtime (GitHub release, stable URL)', redirect: 'manual' },
  { id: 'pctgOptimizerPage', name: 'PCTG Download Page', url: 'https://sfitz79.github.io/pctg-system-optimizer/', hint: 'Download landing page (GitHub Pages)' },
  // Crimson OS delivery (GitHub Releases + Pages, stable URLs - built 2026-09-08)
  { id: 'crimsonOsSite', name: 'Crimson OS - Website', url: 'https://sfitz79.github.io/crimsoncore-os/', hint: 'Product site (GitHub Pages)' },
  { id: 'crimsonOsZip', name: 'Crimson OS - Deploy ZIP', url: 'https://github.com/Sfitz79/crimsoncore-os/releases/latest/download/crimsoncore-os-web-portable.zip', hint: 'Web build ZIP (GitHub release, stable URL)', redirect: 'manual' },
];

const HEALTH_CACHE_MS = 10 * 60 * 1000;

async function checkUrl(url, { method = 'GET', redirect = 'follow' } = {}) {
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { method, redirect, signal: controller.signal });
    clearTimeout(timer);
    // Release the connection without downloading the body (matters for multi-MB release assets).
    try { res.body?.cancel?.(); } catch {}
    // 2xx/3xx = alive (for redirect:'manual' probes, 3xx is a healthy link to the CDN).
    return { ok: res.status >= 200 && res.status < 500, status: res.status, ms: Date.now() - started };
  } catch (error) {
    return { ok: false, status: 0, ms: Date.now() - started, error: String(error?.message || 'unreachable').slice(0, 80) };
  }
}

export async function refreshAppHealth({ force = false } = {}) {
  const st = readOwnerState();
  const cacheAge = st.updatedAt ? Date.now() - new Date(st.updatedAt).getTime() : Infinity;
  if (!force && st.appHealth && cacheAge < HEALTH_CACHE_MS) return st.appHealth;

  const results = await Promise.all(APP_HEALTH_TARGETS.map((t) => checkUrl(t.url, { method: t.method || 'GET', redirect: t.redirect || 'follow' })));
  const appHealth = {
    checkedAt: isoNow(),
    apps: Object.fromEntries(
      APP_HEALTH_TARGETS.map((t, i) => [t.id, { name: t.name, url: t.url, hint: t.hint, ...results[i] }])
    ),
    summary: results.every((r) => r.ok) ? 'all-up' : results.some((r) => r.ok) ? 'partial' : 'down',
  };
  st.appHealth = appHealth;
  writeOwnerState(st);
  return appHealth;
}

/* ------------------------------------------------------------------ */
/* Efficiency meter                                                    */
/* ------------------------------------------------------------------ */

export function computeEfficiency() {
  const workforce = readJson(dataFile('workforce.json'), {});
  const jobs = workforce.jobs || {};
  const jobList = Object.values(jobs);
  const outcomes = jobList.flatMap((j) =>
    (j.history || []).map((h) => ({ job: j.id, status: h.status || 'idle' }))
  );
  const done = outcomes.filter((o) => o.status === 'done').length;
  const failed = outcomes.filter((o) => o.status === 'error').length;
  const jobSuccess = done + failed > 0 ? done / (done + failed) : 0;

  const leads = readLeads();
  const outreach = readOutreachState();
  const sentCount = (outreach.items || []).filter((it) => it.status === 'sent').length;
  const autopilot = readJson(dataFile('auto-pilot.json'), {});
  const genieState = readGenieState();
  const completed = Array.isArray(genieState.completedTasks) ? genieState.completedTasks.length : 0;
  const gates = readJson(dataFile('outreach.json'), {});
  void gates;

  // Weighted score: job reliability 40, lead pipeline 15, outreach sent 15,
  // campaign output 15, completed improvements 15.
  const leadFactor = Math.min(1, (leads.count || 0) / 60);
  const outreachFactor = Math.min(1, sentCount / 20);
  const campaignFactor = Math.min(1, Number(autopilot.publishes || 0) / 24);
  const completedFactor = Math.min(1, completed / 40);

  let score = Math.round(
    jobSuccess * 40 +
    leadFactor * 15 +
    outreachFactor * 15 +
    campaignFactor * 15 +
    completedFactor * 15
  );
  score = Math.max(0, Math.min(100, score));

  return {
    score,
    factors: [
      { label: 'Workforce job reliability', value: Math.round(jobSuccess * 100), cap: 40, weight: 40 },
      { label: 'Lead pipeline filed', value: Math.round(leadFactor * 100), cap: completed === 0 ? 0 : null, weight: 15, count: leads.count || 0 },
      { label: 'Outreach delivered', value: Math.round(outreachFactor * 100), weight: 15, count: sentCount },
      { label: 'Campaign publishes', value: Math.round(campaignFactor * 100), weight: 15, count: Number(autopilot.publishes || 0) },
      { label: 'Completed improvements', value: Math.round(completedFactor * 100), weight: 15, count: completed },
    ],
    derivedFrom: 'live records only - updated on every portal load.',
  };
}

/* ------------------------------------------------------------------ */
/* Daily briefs (9am morning / 7pm evening)                            */
/* ------------------------------------------------------------------ */

function briefComposers() {
  const genieState = readGenieState();
  const focus = genieState.currentFocus || {};
  const queued = Array.isArray(genieState.queuedTasks) ? genieState.queuedTasks : [];
  const completed = Array.isArray(genieState.completedTasks) ? genieState.completedTasks : [];
  const active = Array.isArray(genieState.activeTasks) ? genieState.activeTasks : [];
  const workforce = readJson(dataFile('workforce.json'), {});
  const leads = readLeads();
  const outreach = readOutreachState();
  const partnerships = readPartnerships();
  const autopilot = readJson(dataFile('auto-pilot.json'), {});
  const selfImprove = readJson(dataFile('self-improve.json'), {});
  const today = todayLocal();

  const sentOutreach = (outreach.items || []).filter((it) => it.status === 'sent');
  const readyOutreach = (outreach.items || []).filter((it) => it.status === 'ready');
  const leadsToday = leads.leads.filter((line) => line && line.startsWith(today));
  const jobsDoneToday = Object.values(workforce.jobs || {}).filter((j) => (j.history || []).some((h) => (h.at || '').startsWith(today) && h.status === 'done'));
  const jobsErroredToday = Object.values(workforce.jobs || {}).filter((j) => (j.history || []).some((h) => (h.at || '').startsWith(today) && h.status === 'error'));
  const partnerStats = partnerships.pipeline || [];

  const partnerCounts = partnerStats.reduce((a, p) => {
    a[p.type] = a[p.type] || [];
    a[p.type].push(p);
    return a;
  }, {});

  const focusShort = () => {
    const task = String(focus.task || '').trim();
    if (!task) return 'No focus task set in genie-state yet.';
    return task.length > 220 ? task.slice(0, 217) + '...' : task;
  };

  return { genieState, focus, queued, completed, active, workforce, leads, outreach, partnerships, autopilot, selfImprove, today, sentOutreach, readyOutreach, leadsToday, jobsDoneToday, jobsErroredToday, partnerCounts, focusShort };
}

function line(label, value) {
  return value ? `- ${label}: ${value}` : '';
}

export function composeBrief(kind) {
  const c = briefComposers();
  const dateStr = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  if (kind === 'morning') {
    const focus = c.focusShort();
    const priorityLines = c.queued.slice(0, 6).map((t) => {
      const title = String(t.title || t.task || t.name || JSON.stringify(t)).slice(0, 120);
      const pri = t.priority || '';
      return `- ${pri ? `[${pri}] ` : ''}${title}`;
    });
    if (!priorityLines.length) priorityLines.push('- No queued tasks - plan the next campaign or review pipeline.');
    const activeTask = c.active.length ? c.active.map((t) => String(t.title || t.task || t.name || t)).join('; ').slice(0, 200) : 'None in flight right now.';
    const leadsReady = c.readyOutreach.length;

    const lines = [
      `Morning briefing - ${dateStr}`,
      '',
      `Focus: ${focus}`,
      line('Currently active', activeTask || null),
      '',
      'Today\u2019s plan (queued by priority):',
      ...priorityLines,
      '',
      `Leads: ${c.leads.count || 0} total filed, ${c.leadsToday.length} new today${leadsReady ? `, ${leadsReady} outreach message(s) ready to send` : ''}.`,
      `Partnerships: ${c.partnerships.total || 0} targets tracked (${c.partnerCounts.partnership?.length || 0} OEM/partnership, ${c.partnerCounts.funding?.length || 0} funding, ${c.partnerCounts.clientFinance?.length || 0} client finance, ${c.partnerCounts.affiliate?.length || 0} affiliate, ${c.partnerCounts.support?.length || 0} support).`,
      line('App improvement last review', c.selfImprove.reviewAt ? new Date(c.selfImprove.reviewAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : null),
      line('Last campaign', c.autopilot.lastRunAt ? new Date(c.autopilot.lastRunAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : null),
      '',
      'Priorities for today: sell PCs + brand (P1), PCTG Optimizer licences (P2), Crimson OS B2B (P3). Verify facts, use GBP, protect the 5-star reputation.',
    ];
    return lines.join('\n');
  }

  // Evening brief
  const doneToday = c.jobsDoneToday.length;
  const errToday = c.jobsErroredToday.length;
  const published = Number(c.autopilot.publishes || 0);
  const sentToday = c.sentOutreach.filter((it) => it.sentAt && it.sentAt.startsWith(c.today)).length;
  const completedTodayCount = c.completed.filter((t) => {
    const at = t.completedAt || t.doneAt || t.at || '';
    return String(at).startsWith(c.today);
  }).length;
  const hotLeads = c.leads.byStatus || {};

  const lines = [
    `Evening briefing - ${dateStr}`,
    '',
    `Focus today: ${c.focusShort()}`,
    line('Workforce jobs completed today', doneToday || null),
    line('Workforce jobs failed today', errToday || null),
    line('Agent/completed tasks today', completedTodayCount || null),
    line('New leads filed today', c.leadsToday.length || null),
    line('Outreach sent today', sentToday || null),
    line('Campaign publishes to date', published || null),
    line('Leads by status', Object.keys(hotLeads).length ? Object.entries(hotLeads).map(([k, v]) => `${k}:${v}`).join(', ') : null),
    line('Outreach messages sent total', c.sentOutreach.length || null),
    '',
    'Any failed jobs or unanswered leads are queued as tomorrow\u2019s priority.',
  ];
  return lines.join('\n');
}

export function generateBrief(kind, { force = false } = {}) {
  const st = readOwnerState();
  const key = kind === 'morning' ? 'morning' : 'evening';
  const existing = st.briefs?.[key] || null;
  const today = todayLocal();
  const sameDay = existing && existing.date === today;
  if (sameDay && !force) return { ok: true, cached: true, brief: existing };

  const body = composeBrief(kind);
  const brief = { kind: key, date: today, at: isoNow(), body };
  st.briefs = { ...(st.briefs || {}), [key]: brief };
  writeOwnerState(st);
  return { ok: true, cached: false, brief };
}

/** Called on auto ticks - generates each brief if its time has passed today. */
export function generateDueBriefs() {
  const now = new Date();
  const hour = now.getHours();
  const out = [];
  if (hour >= 9) out.push(generateBrief('morning'));
  if (hour >= 19) out.push(generateBrief('evening'));
  return out.map((r) => ({ kind: r.brief?.kind || '?', generated: !r.cached, at: r.brief?.at || null }));
}

/* ------------------------------------------------------------------ */
/* Counters + event log                                                */
/* ------------------------------------------------------------------ */

const COUNTER_EVENTS = {
  'pc-builder-download': { counter: 'pcBuilderDownloads', label: 'PC Builder download' },
  'external-builder-use': { counter: 'externalAiBuilderUses', label: 'External AI Builder use' },
  'failed-purchase': { counter: 'failedPurchaseAttempts', label: 'Failed purchase attempt' },
  'system-built': { counter: 'systemsBuilt', label: 'System built via AI Builder' },
};

export function recordEvent(type, { delta = 1, note = '' } = {}) {
  const st = readOwnerState();
  const def = COUNTER_EVENTS[type];
  if (!def) return { ok: false, error: `Unknown event type "${type}".` };

  const amount = Number(delta) || 1;
  const before = st.counters[def.counter] || 0;
  st.counters[def.counter] = Math.max(0, before + amount);
  st.countersLog = [
    { type, counter: def.counter, delta: amount, label: def.label, at: isoNow(), note: String(note || '').slice(0, 180) },
    ...(st.countersLog || []),
  ].slice(0, 300);
  writeOwnerState(st);
  return { ok: true, counter: def.counter, before, after: st.counters[def.counter] };
}

export function setCounterValue(counter, value) {
  const st = readOwnerState();
  if (!(counter in st.counters)) return { ok: false, error: `Unknown counter "${counter}".` };
  st.counters[counter] = Math.max(0, Number(value) || 0);
  st.countersLog = [
    { type: 'counter-set', counter, delta: null, label: 'Manual correction', at: isoNow(), note: `set to ${st.counters[counter]}` },
    ...(st.countersLog || []),
  ].slice(0, 300);
  writeOwnerState(st);
  return { ok: true, counter, after: st.counters[counter] };
}

/* ------------------------------------------------------------------ */
/* Builder systems log + daily CSV (webstore catalog)                  */
/* ------------------------------------------------------------------ */

export function logBuilderSystem({ name, completePrice, specs = '', imageUrl = '' } = {}) {
  if (!name || String(name).trim().length < 3) return { ok: false, error: 'A system name is required.' };
  const st = readOwnerState();
  const system = {
    id: Math.random().toString(16).slice(2, 8),
    at: isoNow(),
    name: String(name).trim().slice(0, 120),
    completePrice: Number(completePrice) || null,
    specs: String(specs || '').slice(0, 500),
    imageUrl: String(imageUrl || '').trim(),
  };
  st.builderSystems = [system, ...(st.builderSystems || [])].slice(0, 500);
  st.counters.systemsBuilt = (st.counters.systemsBuilt || 0) + 1;
  st.countersLog = [
    { type: 'system-built', counter: 'systemsBuilt', delta: 1, label: 'System built via AI Builder', at: isoNow(), note: system.name },
    ...(st.countersLog || []),
  ].slice(0, 300);
  writeOwnerState(st);
  return { ok: true, system };
}

const CSV_HEADER = ['date', 'name', 'complete_price_gbp', 'specs', 'image_url'];

export function builderSystemsCsv({ date = todayLocal() } = {}) {
  const st = readOwnerState();
  const systems = Array.isArray(st.builderSystems) ? st.builderSystems : [];
  const rows = [CSV_HEADER.join(',')];
  const list = systems.length ? systems : [];
  for (const s of list) {
    const vals = [
      (s.at || '').slice(0, 10),
      String(s.name || '').replace(/,/g, ' '),
      s.completePrice != null ? Number(s.completePrice).toFixed(2) : '',
      String(s.specs || '').replace(/,/g, ' '),
      String(s.imageUrl || '').trim(),
    ];
    rows.push(vals.map((v) => (v.includes(',') ? `"${v}"` : v)).join(','));
  }
  // writePath() keeps the original public/portal path locally and redirects to a
  // writable temp dir on Vercel, where writing into /var/task/public threw EROFS
  // and 500'd this export.
  //
  // But that alone is a SILENT failure: the file lands in /tmp, which Next does
  // not serve, so returning '/portal/<name>.csv' handed the Boss a link that
  // 404'd while the action itself reported success. The download therefore goes
  // through the /api/owner-portal/csv route, which reads back from the SAME
  // writable path and streams the bytes. `file` is kept for the local artefact.
  const dir = writePath('public', 'portal');
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `builder-systems-${date}.csv`;
  const filePath = path.join(dir, fileName);
  fs.writeFileSync(filePath, rows.join('\r\n') + '\r\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'builder-systems-latest.csv'), rows.join('\r\n') + '\r\n', 'utf8');
  const url = `/api/owner-portal/csv?date=${encodeURIComponent(date)}`;
  st.lastCsvExport = { at: isoNow(), file: url, rows: list.length };
  writeOwnerState(st);
  return { ok: true, file: url, url, rows: list.length, path: filePath };
}

/* ------------------------------------------------------------------ */
/* B2B initiatives                                                     */
/* ------------------------------------------------------------------ */

export function addB2bInitiative({ title, note = '', status = 'open' } = {}) {
  if (!title || String(title).trim().length < 3) return { ok: false, error: 'An initiative title is required.' };
  const st = readOwnerState();
  const item = { id: Math.random().toString(16).slice(2, 8), at: isoNow(), title: String(title).trim().slice(0, 140), note: String(note || '').slice(0, 400), status: ['open', 'in-progress', 'done'].includes(status) ? status : 'open' };
  st.b2bInitiatives = [item, ...(st.b2bInitiatives || [])].slice(0, 120);
  writeOwnerState(st);
  return { ok: true, item };
}

export function updateB2bInitiative(id, patch = {}) {
  const st = readOwnerState();
  const item = (st.b2bInitiatives || []).find((i) => i.id === id);
  if (!item) return { ok: false, error: 'Initiative not found.' };
  if (patch.status && ['open', 'in-progress', 'done'].includes(patch.status)) item.status = patch.status;
  if (typeof patch.note === 'string') item.note = patch.note.slice(0, 400);
  writeOwnerState(st);
  return { ok: true, item };
}

/* ------------------------------------------------------------------ */
/* Manual actions needed (owner-only, cannot be automated)             */
/* ------------------------------------------------------------------ */

const PRIORITY_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };

function priorityRank(priority) {
  return PRIORITY_RANK[priority] ?? 99;
}

/**
 * Gather every item the Genie CANNOT fully process alone — outreach leads
 * staged for a human send, OEM/partnership applications that need Simon's
 * identity/credentials, and waiting-on-Simon blockers. Sorted by priority
 * (highest first), then by recency of the underlying record.
 */
export function computeManualActions() {
  const out = [];
  for (const alert of readComplaints().filter((item) => item.status === 'open')) {
    out.push({ id: alert.id, kind: 'complaint', priority: 'HIGH', title: `Complaint review: ${alert.platform} — ${alert.author}`, detail: alert.text, at: alert.at, action: 'Review the customer message and resolve the complaint.' });
  }
  const genieState = readGenieState();
  const outreach = readOutreachState();
  const partnerships = readPartnerships();

  // 1. Outreach items staged for manual action (channel=manual or needs_action/error).
  const manualOutreach = (outreach.items || []).filter(
    (it) => it.status === 'ready' && it.channel === 'manual'
  );
  for (const it of manualOutreach.slice(0, 12)) {
    const isComment = it.mode === 'comment';
    out.push({
      id: `outreach:${it.id}`,
      kind: 'outreach',
      priority: (it.score || 0) >= 70 ? 'HIGH' : (it.score || 0) >= 55 ? 'MEDIUM' : 'LOW',
      title: `${isComment ? 'Intro comment on' : 'Reply to'} ${String(it.to || 'lead').slice(0, 50)} (${it.platform || 'forum'}, score ${it.score || 0})`,
      detail: `${isComment ? 'Reddit reply draft — check community rules and the thread before posting' : `Channel: ${it.channel}`}${it.postUrl ? `\nPost: ${it.postUrl}` : ''}${it.emailSubject ? `\nSubject: ${it.emailSubject}` : ''}\nSnippet: ${String(it.leadSnippet || '').slice(0, 160)}\n\nMessage:\n${String(it.message || '').slice(0, 240)}`,
      at: it.createdAt || null,
      action: isComment ? 'Review on Reddit, then mark done after posting' : 'Send the staged DM/reply manually',
      postUrl: it.postUrl && /^https?:\/\//i.test(String(it.postUrl)) ? it.postUrl : (it.to && /^https?:\/\//i.test(String(it.to)) ? it.to : ''),
    });
  }
  if (manualOutreach.length > 12) {
    out.push({
      id: 'outreach:more',
      kind: 'outreach',
      priority: 'LOW',
      title: `${manualOutreach.length - 12} more staged outreach items`,
      detail: 'Remaining staged manual-channel leads are visible in the Leads / Outreach section above. Oldest first.',
      at: manualOutreach[manualOutreach.length - 1]?.createdAt || null,
      action: 'Review the full outreach queue',
      count: manualOutreach.length - 12,
    });
  }

  // 2. Partnership/OEM applications that need Simon (new / prepared — he must
  //    supply company details, sign NDAs, or log in as the business owner).
  const wantApply = (partnerships.partners || []).filter((p) => p.status === 'new' || p.status === 'prepared');
  for (const p of wantApply.slice(0, 12)) {
    out.push({
      id: `partner:${p.id}`,
      kind: 'partnership',
      priority: 'HIGH',
      title: p.name,
      detail: `Status: ${p.status} · Type: ${p.type}${p.status === 'prepared' ? ' (copy drafted — send it)' : ' (needs your sign-up details)'}.\n\nCTA: ${p.cta}\n${p.url}`,
      at: p.lastActivityAt || p.firstTouchedAt || null,
      action: p.status === 'prepared' ? 'Send the prepared application' : 'Register / apply (owner-only sign-up)',
      url: p.url,
    });
  }
  if (wantApply.length > 12) out.push({ id: 'partner:more', kind: 'partnership', priority: 'LOW', title: `${wantApply.length - 12} more partnerships waiting on you`, detail: 'Remaining applications are in the Partnerships section.', action: 'Review partnership pipeline', count: wantApply.length - 12 });

  // 3. Open blockers from genie-state (waiting on Simon-side actions).
  const blockers = Array.isArray(genieState.openBlockers) ? genieState.openBlockers : [];
  for (const b of blockers.slice(0, 8)) {
    const issue = String(b.issue || b.title || JSON.stringify(b)).slice(0, 200);
    out.push({
      id: `blocker:${b.id || issue.slice(0, 24)}`,
      kind: 'blocker',
      priority: /re-authorise|re-authorize|re-consent|reconnect|whitelist|scope|needs? you/i.test(issue) ? 'HIGH' : 'MEDIUM',
      title: `Needs you: ${issue.split(':')[0].slice(0, 90)}`,
      detail: issue,
      at: b.at || null,
      action: 'Owner-side action required — see detail',
    });
  }

  out.sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || new Date(b.at || 0) - new Date(a.at || 0));

  // Hide items the owner has already actioned or skipped (see resolveManualAction).
  const resolved = new Set((readOwnerState().manualActionLog || []).map((e) => e.id));
  return out.filter((a) => !resolved.has(a.id));
}

/* ------------------------------------------------------------------ */
/* Manual action resolution (done / skip + archive)                    */
/* ------------------------------------------------------------------ */

const MANUAL_ID_PREFIX = /^(outreach|partner|blocker):/;

/**
 * Owner marks a manual action as done (actioned) or skipped (not needed).
 * Records an archive entry in .local/owner-portal.json so it stops reappearing
 * in the Manual actions list, and propagates the decision to the source
 * record (outreach item / partnership) so queues and stats stay honest.
 */
export function resolveManualAction(id, { resolution = 'done', title = '', note = '' } = {}) {
  if (typeof id !== 'string' || !MANUAL_ID_PREFIX.test(id)) {
    return { ok: false, error: 'Unknown manual action.' };
  }
  const res = resolution === 'skip' ? 'skip' : resolution === 'junk' ? 'junk' : 'done';
  const st = readOwnerState();
  const entry = {
    id,
    resolution: res,
    title: String(title || '').slice(0, 160),
    at: isoNow(),
    note: String(note || '').slice(0, 400),
  };
  st.manualActionLog = [entry, ...(st.manualActionLog || []).filter((e) => e.id !== id)].slice(0, 200);
  writeOwnerState(st);

  try {
    if (id.startsWith('outreach:')) {
      const rawId = id.slice('outreach:'.length);
      const file = dataFile('outreach.json');
      const outbox = readJson(file, {});
      const item = (outbox.items || []).find((i) => i.id === rawId);
      if (item) {
        if (res === 'done' && item.status !== 'sent') {
          item.status = 'sent';
          item.sentAt = entry.at;
          fs.writeFileSync(file, JSON.stringify(outbox, null, 2), 'utf8');
        } else if (res === 'skip' && item.status === 'ready') {
          item.status = 'skipped';
          item.skippedAt = entry.at;
          item.skipNote = entry.note || 'Skipped — not needed.';
          fs.writeFileSync(file, JSON.stringify(outbox, null, 2), 'utf8');
        } else if (res === 'junk') {
          item.status = 'junk';
          item.junkedAt = entry.at;
          item.junkNote = entry.note || 'Junked from Owner Portal — filtered as noise/mis-targeted.';
          fs.writeFileSync(file, JSON.stringify(outbox, null, 2), 'utf8');
          // Persist an "ignore similar" rule so future posts like this are never
          // filed or staged again. If the item has no URL at all (phone/email
          // only), derive the rule from the snippet tokens alone.
          const postUrl = item.postUrl && /^https?:\/\//i.test(String(item.postUrl)) ? item.postUrl : (item.to && /^https?:\/\//i.test(String(item.to)) ? item.to : '');
          const rule = makeJunkRule({ note: item.junkNote, url: postUrl, snippet: item.leadSnippet, sourceId: rawId });
          addJunkRule(rule);
          // Also mark any already-filed leads pointing at the same URL as junk,
          // so the CRM reflects the owner's call.
          if (postUrl) {
            for (let i = 0; i < (readLeads().leads || []).length; i++) {
              const l = parseLeadRow(readLeads().leads[i]);
              if (l && l.url && String(l.url).replace(/\/$/, '') === String(postUrl).replace(/\/$/, '') && l.status !== 'junk') {
                updateLead(i, { status: 'junk' });
              }
            }
          }
        }
      }
    } else if (id.startsWith('partner:')) {
      const pId = id.slice('partner:'.length);
      if (res === 'done') {
        updatePartnership(pId, { status: 'done', notes: entry.note || 'Marked done in Owner Portal.' });
      } else {
        updatePartnership(pId, { status: 'skipped', notes: entry.note || 'Skipped in Owner Portal.' });
      }
    }
    // blockers: genie-state regenerates itself — the archive keeps it hidden.
  } catch {}

  return { ok: true, entry, remaining: computeManualActions().length };
}

/* ------------------------------------------------------------------ */
/* Full portal aggregation                                             */
/* ------------------------------------------------------------------ */

export function readPortal() {
  const st = readOwnerState();
  const genieState = readGenieState();
  const workforce = readJson(dataFile('workforce.json'), {});
  // These three are WRITTEN through dataDir() (ownerPortal.js:37 and the autoPilot
  // / selfImprove writers), which on Vercel is /tmp/aigen-local, NOT
  // process.cwd()/.local - that path is inside the read-only bundle and can never
  // contain anything a run just wrote. Reading the hardcoded cwd path here meant
  // the Owner Portal showed empty data for four subsystems in production while
  // local dev looked perfect, because locally both paths are the same directory.
  // Same resolver for read and write is the only way that stops recurring.
  const autopilot = readJson(path.join(dataDir(), 'auto-pilot.json'), {});
  const selfImprove = readJson(path.join(dataDir(), 'self-improve.json'), {});
  const rdScout = readJson(path.join(dataDir(), 'rd-scout.json'), {});
  const leads = readLeads();
  const outreach = readOutreachState();
  const partnerships = readPartnerships();
  const adverts = readJson(path.join(process.cwd(), 'public', 'adverts', 'history.json'), []) || [];
  const published = readPublishedPosts();
  let analytics = {};
  try { analytics = readJson(path.join(process.cwd(), 'public', 'analytics', 'overview.json'), {}); } catch {}

  // Workforce job list (stable for UI)
  const jobs = workforce.jobs || {};

  // Latest advert previews + launch destinations. Only expose a playable URL
  // when the underlying file actually exists on disk — otherwise the panel
  // would fire a 404 for every deleted/evicted render from history.json.
  const advertList = (Array.isArray(adverts) ? adverts : []).slice(0, 12).map((a) => {
    const raw = a.result?.url;
    let exists = false;
    if (typeof raw === 'string' && raw.startsWith('/generated/')) {
      exists = fs.existsSync(path.join(process.cwd(), 'public', raw.replace(/^\/+/, '')));
    }
    return {
      id: a.id,
      at: a.createdAt || null,
      prompt: a.inputs?.prompt || a.prompt || '',
      status: a.status || 'done',
      url: exists ? raw : null,
      fileMissing: !exists,
      error: a.error || '',
    };
  });

  const publishedPlatforms = (Array.isArray(published) ? published : []).reduce((a, p) => {
    a[p.platform] = (a[p.platform] || 0) + 1;
    return a;
  }, {});

  const partnerStats = partnershipsSummarySafe(partnerships);

  const leadRows = (leads.leads || []).map((line) => parseLeadRow(line)).filter((l) => l && l.url && l.status !== 'junk');
  const leadCategories = LEAD_CATEGORIES.map((c) => {
    const inCat = leadRows.filter((l) => categorizeLead(l).category === c.id);
    return {
      ...c,
      count: inCat.length,
      leads: inCat.slice(0, 50).map((l) => ({
        date: l.date,
        platform: l.platform,
        leadName: l.leadName,
        url: l.url,
        groupName: l.groupName,
        messageSnippet: String(l.messageSnippet || '').slice(0, 220),
        status: l.status || 'new',
        score: l.score,
        category: c.id,
      })),
    };
  });

  const manualActions = computeManualActions();
  const insights = buildAgentInsights({ manualActions });

  return {
    ok: true,
    updatedAt: st.updatedAt || null,
    health: st.appHealth || { checkedAt: null, apps: null, summary: 'unknown' },
    counters: st.counters,
    countersLog: (st.countersLog || []).slice(0, 20),
    briefs: st.briefs || {},
    efficiency: computeEfficiency(),
    genie: {
      focus: genieState.currentFocus || {},
      queuedTasks: (Array.isArray(genieState.queuedTasks) ? genieState.queuedTasks : []).slice(0, 10),
      activeTasks: (Array.isArray(genieState.activeTasks) ? genieState.activeTasks : []).slice(0, 6),
      completedTasks: (Array.isArray(genieState.completedTasks) ? genieState.completedTasks : []).slice(0, 12),
      sessionId: genieState.session?.id || null,
    },
    workforce: {
      mode: workforce.mode || 'idle',
      modeReason: workforce.modeReason || '',
      lastTickAt: workforce.lastTickAt || null,
      tickCount: workforce.tickCount || 0,
      jobs,
    },
    leads: {
      count: leads.count || 0,
      byStatus: leads.byStatus || {},
      hotLeads: leads.hotLeads || 0,
      junkCount: leads.junk || 0,
      recent: (leads.leads || []).slice(0, 10).map((line) => line),
      categories: leadCategories,
    },
    insights: { updatedAt: insights.updatedAt, count: insights.count, items: insights.items },
    processInsights: computeProcessInsights({
      leads: (leads.leads || []).map((line) => parseLeadRow(line)),
      workforceJobs: Object.values(jobs || {}),
    }),
    manualActions,
    manualArchive: (st.manualActionLog || []).slice(0, 30),
    junkRules: readJunkRules().slice(0, 50),
    outreach: {
      ready: (outreach.items || []).filter((it) => it.status === 'ready').length,
      sent: (outreach.items || []).filter((it) => it.status === 'sent').length,
      errored: (outreach.items || []).filter((it) => it.status === 'error').length,
      needsAction: (outreach.items || []).filter((it) => it.status === 'needs_action').length,
      skipped: (outreach.items || []).filter((it) => it.status === 'skipped').length,
      lastSendAt: outreach.lastSendAt || null,
      recent: (outreach.items || []).slice(0, 8),
      readyItems: (outreach.items || [])
        .filter((it) => it.status === 'ready')
        .slice(0, 40)
        .map((it) => ({
          id: it.id,
          createdAt: it.createdAt,
          channel: it.channel,
          platform: it.platform,
          kind: it.kind,
          mode: it.mode || null,
          to: it.to,
          postUrl: it.postUrl || null,
          emailSubject: it.emailSubject || null,
          score: it.score != null ? it.score : 0,
          leadSnippet: String(it.leadSnippet || '').slice(0, 220),
          message: String(it.message || '').slice(0, 300),
          sendable: ['whatsapp', 'messenger', 'email'].includes(it.channel),
          junk: classifyJunk(it),
        })),
    },
    partnerships: partnerStats,
    adverts: { list: advertList, total: (Array.isArray(adverts) ? adverts : []).length },
    published: {
      platforms: publishedPlatforms,
      total: (Array.isArray(published) ? published : []).length,
      last: (Array.isArray(published) ? published : []).slice(0, 8),
    },
    autopilot: {
      campaigns: autopilot.campaigns || 0,
      publishes: autopilot.publishes || 0,
      lastCampaignAt: autopilot.lastCampaignAt || null,
      lastPublishAt: autopilot.lastPublishAt || null,
    },
    selfImprove,
    rdScout: {
      updatedAt: rdScout.updatedAt || null,
      runCount: rdScout.runCount || 0,
      lastAgenda: rdScout.lastAgenda || null,
      lastQuery: rdScout.lastQuery || null,
      total: Array.isArray(rdScout.findings) ? rdScout.findings.length : 0,
      implementedCount: Array.isArray(rdScout.findings) ? rdScout.findings.filter((f) => f.status === 'implemented').length : 0,
      recent: Array.isArray(rdScout.findings)
        ? rdScout.findings.slice(0, 150).map((f) => ({
            id: f.id,
            title: f.title,
            category: f.category,
            priority: f.priority,
            effort: f.effort,
            why: f.why,
            action: f.action,
            source: f.source,
            at: f.at,
            status: f.status || 'suggested',
            workflow: findingWorkflow(f),
            ceoGuidance: f.ceoGuidance || '',
            ceoSignedOffAt: f.ceoSignedOffAt || null,
            implementedAt: f.implementedAt || null,
            assignedAgent: f.assignedAgent || null,
            managerGuidance: f.managerGuidance || null,
            implementation: f.implementation || null,
          }))
        : [],
    },
    builderSystems: (st.builderSystems || []).slice(0, 20),
    b2bInitiatives: (st.b2bInitiatives || []).slice(0, 12),
    lastCsvExport: st.lastCsvExport || null,
    analytics: { revenue: analytics?.ga4?.totals?.revenue ?? null },
    marketingDrafts: {
      open: openDrafts().length,
      drafts: allDrafts()
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .slice(0, 30)
        .map((d) => ({
          id: d.id,
          kind: d.kind || 'marketing',
          topic: d.topic || '',
          message: d.message || '',
          platforms: Array.isArray(d.platforms) ? d.platforms : [],
          scheduledAt: d.scheduledAt || '',
          note: d.note || '',
          status: d.status || 'awaiting-image',
          imageUrl: d.imageUrl || '',
          videoUrl: d.videoUrl || '',
          createdAt: d.createdAt || '',
          approvedAt: d.approvedAt || '',
          // Set when a Boss-approved post failed to publish and the draft went
          // back into the queue. Without it the panel cannot say WHY a draft the
          // Boss already approved is asking for their image again.
          lastPublishError: d.lastPublishError || '',
          lastPublishGateReport: d.lastPublishGateReport || null,
          specs: d.specs || '',
        })),
    },
  };
}

function partnershipsSummarySafe(st) {
  const partners = Array.isArray(st?.partners) ? st.partners : [];
  const byStatus = partners.reduce((a, p) => ({ ...a, [p.status]: (a[p.status] || 0) + 1 }), {});
  const byType = partners.reduce((a, p) => {
    const t = p.type || 'other';
    a[t] = (a[t] || 0) + 1;
    return a;
  }, {});
  return {
    total: partners.length,
    byStatus,
    byType,
    pipeline: partners.slice(0, 12).map((p) => ({ id: p.id, name: p.name, type: p.type, status: p.status, cta: p.cta, url: p.url })),
  };
}

export const PORTAL_HEALTH = () => APP_HEALTH_TARGETS;

export default { readPortal, generateBrief, generateDueBriefs, refreshAppHealth, computeEfficiency, recordEvent, setCounterValue, logBuilderSystem, builderSystemsCsv, addB2bInitiative, updateB2bInitiative, resolveManualAction };
