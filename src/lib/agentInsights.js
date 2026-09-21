import fs from 'node:fs';
import path from 'node:path';
import { readLeads } from './leads';

let cache = null;
let cacheAt = 0;
const CACHE_MS = 60 * 1000;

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

export function buildAgentInsights({ force = false, manualActions = [] } = {}) {
  const now = Date.now();
  if (!force && cache && now - cacheAt < CACHE_MS) return cache;

  const items = [];

  const healthState = readJson(path.join(process.cwd(), '.local', 'owner-portal.json'), {});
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

  const outreach = readJson(path.join(process.cwd(), '.local', 'outreach.json'), {});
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

  const rd = readJson(path.join(process.cwd(), '.local', 'rd-scout.json'), {});
  const findings = Array.isArray(rd.findings) ? rd.findings : [];
  const effortRank = { S: 0, M: 1, L: 2 };
  const pendingFindings = findings.filter((f) => f.status !== 'implemented');
  const targetFindings = pendingFindings.length ? pendingFindings : findings;
  const topFinding = [...targetFindings]
    .sort(
      (a, b) =>
        (FINDING_RANK[a.priority] ?? 3) - (FINDING_RANK[b.priority] ?? 3) ||
        (effortRank[a.effort] ?? 3) - (effortRank[b.effort] ?? 3)
    )[0];
  if (topFinding) {
    const isImpl = topFinding.status === 'implemented';
    items.push({
      id: 'rd-top',
      type: isImpl ? 'status' : 'recommendation',
      priority: isImpl ? 'LOW' : String(topFinding.priority || 'medium').toUpperCase(),
      title: isImpl ? `R&D initiative implemented: ${topFinding.title}` : `R&D scout suggests: ${topFinding.title}`,
      detail: `${String(topFinding.why || '').slice(0, 150)} Action: ${String(topFinding.action || '').slice(0, 150)}`,
      action: isImpl ? `Implemented by ${topFinding.assignedAgent || 'agent'} under Genie CEO/COO guidance` : `Effort ${topFinding.effort || '?'} — click "Go / Implement" to authorize the agent under manager guidance`,
      source: topFinding.source || 'docs/rd-scout.md',
      findingId: topFinding.id,
      findingStatus: topFinding.status || 'suggested',
    });
  }

  const workforce = readJson(path.join(process.cwd(), '.local', 'workforce.json'), {});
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

  const result = { updatedAt: isoNow(), count: items.length, items };
  cache = result;
  cacheAt = now;
  return result;
}

export default { buildAgentInsights };