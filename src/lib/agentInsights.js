import { findingWorkflow } from './rdWorkflow.js';
import fs from 'node:fs';
import path from 'node:path';
import { readLeads } from './leads.js';
import { dataFile } from './config.js';

let cache = null;
let cacheAt = 0;
const CACHE_MS = 60 * 1000;

const STATE_FILE = dataFile('agent-insights-state.json');

const PRIORITY_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const FINDING_RANK = { high: 0, medium: 1, low: 2 };

function readJson(file, fallback = null) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

const isoNow = () => new Date().toISOString();

/* ------------------------------------------------------------------ */
/* Implement / decline state — the owner can auto-implement a          */
/* suggestion ("Genie, do it") or decline it ("remove this one").      */
/* Both resolutions are persisted so the card stops nagging.           */
/* ------------------------------------------------------------------ */

function readState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeState(st) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(st, null, 2), 'utf8');
  } catch (e) {
    console.error('agent-insights state write failed', e?.message || e);
  }
}

export function flushInsightsCache() {
  cache = null;
  cacheAt = 0;
}

/** Owner declined a suggestion — remove it from the card until it genuinely recurs. */
export function dismissInsight(id) {
  const st = readState();
  if (!(st.dismissed || {})[String(id)]) {
    st.dismissed = st.dismissed || {};
    st.dismissed[String(id)] = { at: isoNow() };
    writeState(st);
  }
  flushInsightsCache();
  return { ok: true, id };
}

/** Owner auto-implemented a suggestion — record it handled + never nag again. */
export function markInsightImplemented(id, { note = '', findingId = null } = {}) {
  const st = readState();
  st.implemented = st.implemented || {};
  const entry = { at: isoNow(), note };
  if (findingId) entry.findingId = String(findingId);
  st.implemented[String(id)] = entry;
  writeState(st);
  flushInsightsCache();
  return { ok: true, id, note };
}

function isResolved(id, st, findingId) {
  const rec = (st.dismissed || {})[String(id)] || (st.implemented || {})[String(id)];
  if (!rec) return false;
  // The rd-top card must reappear when the TOP finding changes: a resolution
  // tied to one finding (9833c4be01...) should not silently hide the next
  // CEO-approved finding. Decline still hides it (owner said "not this").
  if (id === 'rd-top' && findingId && !(st.dismissed || {})[String(id)]) {
    return rec.findingId === String(findingId);
  }
  return true;
}

/**
 * Auto-implement a suggestion. Dispatches per suggestion id so the button
 * performs the REAL next step (delegate R&D, re-check health, send the top
 * ready outreach message, re-run errored jobs). Owner-only items
 * (partnerships, blockers) are not auto-executable and stay in Manual actions.
 */
export async function resolveInsight(id) {
  const { computeManualActions } = await import('./ownerPortal');
  const { items } = buildAgentInsights({ force: true, manualActions: computeManualActions() });
  const item = items.find((i) => i.id === id);
  // Allow resolving even if the item already dropped off (double-click / cache).
  if (!item) {
    markInsightImplemented(id, { note: 'Suggestion already resolved.' });
    return { ok: true, note: 'Suggestion resolved.', action: 'generic' };
  }

  switch (String(id)) {
    case 'rd-top': {
      // Nothing eligible passed the approved filter, so this card is showing the
      // fallback finding purely for information. Refuse here, name the lane, and
      // CLEAR the card - otherwise it rebuilds on every 60s cache refresh and
      // re-reports the same blocker forever.
      if (item.needsCeoDecision) {
        markInsightImplemented(id, {
          note: `Finding ${item.findingId} is in the '${item.findingStatus}' lane - no code work attempted. Needs a CEO decision.`,
          findingId: item.findingId,
        });
        return {
          ok: false,
          error: `Finding ${item.findingId} ("${item.title}") is in the '${item.findingStatus}' lane - the app engineer never attempts it. Review it in R&D and approve or reject it; this card is now cleared so it will not repeat.`,
        };
      }
      if (item.findingStatus !== 'implemented' && item.findingId) {
        // Delegate to the REAL app-engineer pipeline (patch -> syntax verify ->
        // next build for nextjs -> rollback on failure); it only marks the
        // finding implemented once a verified code change is on disk.
        const { runAppEngineer } = await import('./productControl');
        const r = await runAppEngineer({
          productId: item.product || undefined,
          findingId: item.findingId,
          forceRetry: true,
        });
        // Routed = correctly handed to a non-code lane (docs/content/marketing);
        // that's not a failure — mark the suggestion handled and explain where.
        if (r && r.routed) {
          markInsightImplemented(id, { note: `R&D finding ${item.findingId} routed to ${r.note || 'the non-code lane'} — no code apply needed.`, findingId: item.findingId });
          return { ok: true, note: `R&D finding routed (no code): ${r.note || ''}`, action: 'rd-routed' };
        }
        if (!r || r.applied !== 1) {
          return {
            ok: false,
            error: `App engineer did not apply ${item.findingId}: ${r?.note || 'no patch applied (see R&D catalogue / app-engineer history).'}`,
          };
        }
        markInsightImplemented(id, { note: `R&D finding ${item.findingId} applied by app engineer (${r.note || 'verified code change'}).`, findingId: item.findingId });
        return { ok: true, note: `R&D finding delegated to the app engineer and applied (${r.note || ''}).`, action: 'rd' };
      }
      markInsightImplemented(id, { note: 'R&D already implemented — cleared.', findingId: item.findingId });
      return { ok: true, note: 'R&D finding already implemented — suggestion cleared.', action: 'rd' };
    }
    case 'health-down': {
      const { refreshAppHealth } = await import('./ownerPortal');
      const health = await refreshAppHealth({ force: true });
      const down = Object.entries(health.apps || {}).filter(([, a]) => !a.ok);
      if (down.length) {
        return {
          ok: false,
          error: `Re-checked — ${down.length} endpoint(s) still down (${down.map(([, a]) => a.name).join(', ')}). Fix upstream, then run "Health check now" in the App health card.`,
        };
      }
      markInsightImplemented(id, { note: 'Health re-check passed — all endpoints up.' });
      return { ok: true, note: 'Health re-check passed — all endpoints up.', action: 'health' };
    }
    case 'outreach-ready': {
      const { readOutreachState, sendApprovedItems } = await import('./outreach');
      const outreach = readOutreachState();
      const ready = (outreach.items || []).filter((it) => it.status === 'ready' && ['whatsapp', 'messenger', 'email'].includes(it.channel));
      if (!ready.length) {
        markInsightImplemented(id, { note: 'No ready outgoing messages left.' });
        return { ok: true, note: 'No ready outgoing messages left — cleared.', action: 'outreach' };
      }
      const r = await sendApprovedItems({ ids: [ready[0].id] });
      const sent = (r.results || []).filter((x) => x.sent);
      if (!sent.length) {
        const blocker = (r.results || []).find((x) => x.blocked);
        return { ok: false, error: blocker ? `Blocked by quality/price gate: ${blocker.error}` : 'Outreach send failed — see the Manual actions card.' };
      }
      markInsightImplemented(id, { note: `Sent top ready message to ${sent[0].to}.` });
      return { ok: true, note: `Sent the top ready outreach message (${sent[0].to}).`, action: 'outreach' };
    }
    case 'workforce-errors': {
      const { readWorkforceState, runSingleJob } = await import('./workforce');
      const st = readWorkforceState();
      const errored = Object.values(st.jobs || {}).filter((j) => j.status === 'error');
      if (!errored.length) {
        markInsightImplemented(id, { note: 'No errored workforce jobs remain.' });
        return { ok: true, note: 'No errored jobs right now — cleared.', action: 'workforce' };
      }
      const single = errored.sort((a, b) => (b.erroredAtMs || 0) - (a.erroredAtMs || 0))[0];
      const r = await runSingleJob(single.id);
      if (r?.ok === false) return { ok: false, error: r.error || 'Workforce job re-run failed.' };
      const stillErrored = Object.values(readWorkforceState().jobs || {}).filter((j) => j.status === 'error');
      if (!stillErrored.length) markInsightImplemented(id, { note: `Re-ran ${single.id} — no errors remain.` });
      return { ok: true, note: `Re-ran errored job ${single.id}.`, action: 'workforce' };
    }
    case 'partners-ready':
    case 'owner-blocker':
      return { ok: false, error: 'This one needs the owner — use the Manual actions card below.' };
    case 'leads-today':
      markInsightImplemented(id, { note: 'Acknowledged — cleared.' });
      return { ok: true, note: 'Acknowledged — suggestion cleared.', action: 'leads' };
    default:
      markInsightImplemented(id, { note: 'Cleared from the card.' });
      return { ok: true, note: 'Suggestion cleared.', action: 'generic' };
  }
}

export function buildAgentInsights({ force = false, manualActions = [] } = {}) {
  const now = Date.now();
  if (!force && cache && now - cacheAt < CACHE_MS) return cache;

  const items = [];

  const healthState = readJson(dataFile('owner-portal.json'), {});
  const appHealth = healthState.appHealth || null;
  if (appHealth?.apps) {
    const down = Object.entries(appHealth.apps).filter(([, a]) => !a.ok);
    if (down.length) {
      items.push({
        id: 'health-down',
        type: 'alert',
        priority: 'HIGH',
        title: `${down.length} product endpoint${down.length > 1 ? 's' : ''} down — ${down[0][1].name}`,
        detail: down.map(([, a]) => `${a.name}: ${a.error || `HTTP ${a.status}`}`).join(' · '),
        action: 'Fix the endpoint, then run "Health check now" in the app health card',
        source: `checked at ${String(appHealth.checkedAt || '').slice(11, 19)} UTC`,
      });
    }
  }

  const outreach = readJson(dataFile('outreach.json'), {});
  const readyItems = (Array.isArray(outreach.items) ? outreach.items : []).filter((it) => it.status === 'ready');
  if (readyItems.length) {
    const high = readyItems.filter((it) => (it.score || 0) >= 70);
    const next = high[0] || readyItems[0];
    items.push({
      id: 'outreach-ready',
      type: 'opportunity',
      priority: high.length ? 'HIGH' : 'MEDIUM',
      title: `${readyItems.length} staged outreach message${readyItems.length > 1 ? 's' : ''} ready${high.length ? ` — ${high.length} high-value` : ''}`,
      detail: `${String(next.to || 'lead').slice(0, 50)} (score ${next.score || 0}) — ${String(next.message || next.leadSnippet || '').slice(0, 130)}`,
      action: 'Open the Manual actions card, expand the item and send it',
      source: `.local/outreach.json`,
    });
  }

  const wantApply = (Array.isArray(manualActions) ? manualActions : []).filter((a) => a.kind === 'partnership');
  if (wantApply.length) {
    const p = wantApply[0];
    items.push({
      id: 'partners-ready',
      type: 'opportunity',
      priority: 'HIGH',
      title: `${wantApply.length} OEM/partnership application${wantApply.length > 1 ? 's' : ''} waiting on you — ${String(p.title).slice(0, 60)}`,
      detail: p.detail ? String(p.detail).slice(0, 180) : '',
      action: p.action || 'Register / send the prepared application',
      source: p.url || '.local/partnerships.json',
    });
  }

  const blockers = (Array.isArray(manualActions) ? manualActions : []).filter((a) => a.kind === 'blocker');
  if (blockers.length) {
    const b = blockers[0];
    items.push({
      id: 'owner-blocker',
      type: 'alert',
      priority: 'HIGH',
      title: `Owner action needed — ${String(b.title || 'blocker').slice(0, 80)}`,
      detail: b.detail ? String(b.detail).slice(0, 180) : '',
      action: b.action || 'See the Manual actions card for the full detail',
      source: 'genie-state.json open blockers',
    });
  }

  const rd = readJson(dataFile('rd-scout.json'), {});
  const findings = Array.isArray(rd.findings) ? rd.findings : [];
  const effortRank = { S: 0, M: 1, L: 2 };
  const pendingFindings = findings.filter(f => f.status !== 'implemented' && f.status !== 'rejected');
  const targetFindings = pendingFindings.length ? pendingFindings : findings;
  const score = (f) =>
    (FINDING_RANK[f.priority] ?? 3) * 10 + (effortRank[f.effort] ?? 3);
  // Prefer the top CEO-APPROVED S/M finding that the app engineer can actually
  // apply (matches runAppEngineer eligibility), so the Auto-implement button
  // always dispatches real work. Fall back to the top pending finding (any
  // status) when nothing is eligible, keeping the card informative - but the
  // fallback is marked needsCeoDecision so the Go/Implement path refuses it
  // with the real reason instead of spending a patch cycle to be told so.
  const eligibleFindings = targetFindings
    .filter(
      (f) =>
        findingWorkflow(f).readyToImplement && !f.engineer?.applied
    )
    .sort((a, b) => score(a) - score(b));
  const topFinding = eligibleFindings[0] || targetFindings.filter(f => findingWorkflow(f).needsCeoReview).sort((a, b) => score(a) - score(b))[0];
  if (topFinding) {
    const isImpl = topFinding.status === 'implemented';
    items.push({
      id: 'rd-top',
      type: isImpl ? 'status' : 'recommendation',
      priority: isImpl ? 'LOW' : String(topFinding.priority || 'medium').toUpperCase(),
      title: isImpl ? `R&D initiative implemented: ${topFinding.title}` : `R&D scout suggests: ${topFinding.title}`,
      detail: `${String(topFinding.why || '').slice(0, 150)} Action: ${String(topFinding.action || '').slice(0, 150)}`,
      action: isImpl ? `Implemented by ${topFinding.assignedAgent || 'agent'} under Genie CEO/COO guidance` : !findingWorkflow(topFinding).readyToImplement ? findingWorkflow(topFinding).blocker : `Effort ${topFinding.effort || '?'} — click "Go / Implement" to authorize the agent under manager guidance`,
      source: topFinding.source || 'docs/rd-scout.md',
      findingId: topFinding.id,
      product: topFinding.product || 'aigen',
      findingStatus: topFinding.status || 'suggested',
      needsCeoDecision: findingWorkflow(topFinding).needsCeoReview,
    });
  }

  const workforce = readJson(dataFile('workforce.json'), {});
  const errored = Object.values(workforce.jobs || {}).filter((j) => j.status === 'error');
  if (errored.length) {
    items.push({
      id: 'workforce-errors',
      type: 'alert',
      priority: 'MEDIUM',
      title: `${errored.length} workforce job${errored.length > 1 ? 's' : ''} in error state — ${errored[0].id}`,
      detail: String(errored[0].lastNote || errored[0].lastError || '').slice(0, 180),
      action: 'Open Workforce, expand the job and check its run history',
      source: `.local/workforce.json`,
    });
  }

  try {
    const leads = readLeads();
    const today = isoNow().slice(0, 10);
    const todays = (leads.leads || []).filter((line) => line && line.startsWith(today));
    if (todays.length) {
      items.push({
        id: 'leads-today',
        type: 'status',
        priority: 'LOW',
        title: `${todays.length} new lead${todays.length > 1 ? 's' : ''} filed today — catalogue is healthy`,
        detail: `Total ${leads.count || 0} on file, grouped into ${leads.byStatus ? Object.keys(leads.byStatus).length : 0} status bucket(s).`,
        action: 'Review the Scouted leads card for the newest entries',
        source: 'public/leads/leads.csv',
      });
    }
  } catch {}

  items.sort(
    (a, b) =>
      (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
      (a.type === 'alert' ? 0 : 1) - (b.type === 'alert' ? 0 : 1)
  );

  // Drop suggestions the owner already auto-implemented or declined, so the
  // card only ever shows genuinely open next-steps.
  const st = readState();
  const open = items.filter((i) =>
    i.id === 'rd-top' && i.findingId
      ? !isResolved(i.id, st, i.findingId)
      : !isResolved(i.id, st)
  );

  const result = { updatedAt: isoNow(), count: open.length, items: open };
  cache = result;
  cacheAt = now;
  return result;
}

export default { buildAgentInsights };