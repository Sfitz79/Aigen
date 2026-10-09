'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDown, Briefcase, CheckCircle2, ChevronDown, ChevronRight,
  Crown, GitBranch, Plus, RefreshCw, Send, Star, UserPlus, Users, X, Zap,
} from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';

const LEVEL_STYLES = {
  owner: 'border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300',
  genie: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  senior: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  manager: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  head: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  worker: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
};

const LEVEL_ICONS = { owner: Crown, genie: Crown, senior: Crown, head: Briefcase, manager: GitBranch, worker: Zap };

function Badge({ level }) {
  const Icon = LEVEL_ICONS[level] || Zap;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${LEVEL_STYLES[level] || LEVEL_STYLES.worker}`}>
      <Icon className="h-3 w-3" />
      {level}
    </span>
  );
}

  function PersonCard({ member, sub }) {
    const hasStats = member.stats && (member.stats.tasksDone || member.stats.tasksOpen || member.stats.rating != null);
    // Skills are the preload the CEO mandated on 2026-10-05: every worker is loaded
    // with the agent files it needs for the job asked. `skills` is the full list;
    // `agentFile` is only the primary, so the list is what makes the preload visible.
    const skills = Array.isArray(member.skills) ? member.skills : (member.agentFile ? [member.agentFile] : []);
    const auth = member.authority || null;
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-white">{member.name}</span>
          <Badge level={member.level} />
        </div>
        {(member.role || member.focus) && <div className="mt-0.5 text-xs text-slate-400">{member.role}{member.focus ? ` �?" ${member.focus}` : ''}</div>}

        {skills.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1" title="Preloaded skills - agents loaded for this role">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">skills</span>
            {skills.map((s) => (
              <span key={s} className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5 font-mono text-[10px] text-slate-300">{s}</span>
            ))}
          </div>
        )}

        {auth && (
          <div className="mt-1 flex flex-wrap gap-1 text-[10px] text-slate-400">
            {auth.isOperationsExpert && <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5">operations expert</span>}
            {auth.maySetDepartmentGoals && <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5">sets goals</span>}
            {auth.mayCreateWorkersWithoutPermission && <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5">may hire freely</span>}
            {auth.mayAutoImplementQualityPassedWork && <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5">may auto-implement</span>}
            {auth.mayWebResearchForSkills && <span className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5">may research skills</span>}
            {auth.isCodingPlanningExecutionDesignExpert && <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5">code/plan/design expert</span>}
            {auth.ownsQualityChecks && <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5">quality</span>}
            {auth.ownsIntegrityChecks && <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5">integrity</span>}
            {auth.requestsKnowledgeFrom && <span className="rounded border border-slate-600 bg-slate-800/60 px-1.5 py-0.5">requests knowledge from {auth.requestsKnowledgeFrom}</span>}
            {auth.executesAssignedTasks && <span className="rounded border border-slate-600 bg-slate-800/60 px-1.5 py-0.5">executes</span>}
            {auth.reportsTo && <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5">reports to {auth.reportsTo}</span>}
          </div>
        )}

        {hasStats && (
          <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500">
            {member.stats.tasksDone > 0 && <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-emerald-400" />{member.stats.tasksDone} done</span>}
            {member.stats.tasksOpen > 0 && <span className="inline-flex items-center gap-1"><Activity className="h-3 w-3 text-amber-400" />{member.stats.tasksOpen} open</span>}
            {member.stats.rating != null && <span className="inline-flex items-center gap-1"><Star className="h-3 w-3 text-amber-400" />{member.stats.rating}/5</span>}
          </div>
        )}
        {sub && <div className="mt-1 text-[11px] text-slate-500">{sub}</div>}
      </div>
    );
  }

  /**
   * Group a department's team into the three tiers the CEO defined on 2026-10-05:
   * Senior Manager -> Head -> Workers. Rendered from whatever is in org.json, so a
   * department added later appears with its own chain and no code change here.
   * Returns null when the department has no members, so the caller can keep its
   * own empty state.
   */
  function TierGroup({ department, team, nameOf }) {
    const tier = (lvl) => team.filter((m) => m.level === lvl);
    const seniors = tier('senior');
    const heads = tier('head');
    const others = team.filter((m) => !['senior', 'head'].includes(m.level));
    if (team.length === 0) return null;

    const block = (label, members, tone) => (
      members.length > 0 && (
        <div className="mt-2">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
          <div className={`space-y-1.5 ${tone}`}>
            {members.map((m) => (
              <PersonCard key={m.id} member={m} sub={m.reportsTo ? `reports to ${nameOf(m.reportsTo)}` : 'reports to the CEO'} />
            ))}
          </div>
        </div>
      )
    );

    return (
      <div>
        {block('Senior Manager - sets goals, may hire, may auto-implement', seniors, 'border-l-2 border-amber-500/40 pl-2')}
        {block('Head - assigns workload, owns quality & integrity', heads, 'border-l-2 border-emerald-500/40 pl-2')}
        {block('Workers - execute assigned tasks', others, 'border-l-2 border-slate-700 pl-2')}
      </div>
    );
  }


const ACTIONS = [
  { id: 'hire', label: 'Hire', icon: UserPlus, fields: [['name', 'Name'], ['level', 'Level (senior=Senior Manager / head=Head / worker=Worker)'], ['department', 'Department'], ['role', 'Role']] },
  { id: 'delegate', label: 'Delegate', icon: Send, fields: [['task', 'Task'], ['to', 'Who (member name)'], ['priority', 'Priority']] },
  {
    id: 'complete', label: 'Complete task', icon: CheckCircle2, fields: [['task', 'Task id or title'], ['result', 'Result delivered']],
  },
  { id: 'review', label: 'Review', icon: Star, fields: [['member', 'Member'], ['rating', 'Rating (0-5)'], ['notes', 'Notes']] },
];

export default function OrgPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [openDept, setOpenDept] = useState(null);
  const [action, setAction] = useState(null);
  const [fields, setFields] = useState({});
  const [standup, setStandup] = useState(null);

  // Resolve a reportsTo id to a name for the reporting line. Memoised on `data` so
  // it rebuilds when the org reloads rather than going stale between a hire and the
  // next render.
  const nameIndex = useMemo(() => {
    const idx = new Map();
    for (const m of data?.raw?.members || []) idx.set(m.id, m.name);
    return idx;
  }, [data]);
  const nameOfMember = useCallback((id) => nameIndex.get(id) || 'unknown', [nameIndex]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/org?raw=1');
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Unable to load organisation');
      setData(json);
      setError('');
    } catch (err) {
      setError(String(err?.message || err));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const runStandup = useCallback(async () => {
    try {
      const res = await fetch('/api/org?standup=1');
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Unable to load standup');
      setStandup(json.text || '');
    } catch (err) {
      setStandup(`(could not load standup: ${String(err?.message || err)})`);
    }
  }, []);

  useEffect(() => {
    load();
    runStandup();
  }, [load, runStandup]);

  const runAction = async (name, payload) => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/org', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: name, ...payload }),
      });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || `Action ${name} failed`);
      const summary =
        json.text ||
        json.note ||
        (json.task ? `Task ${json.task.status}: ${json.task.title}${json.task.assigneeName ? ` → ${json.task.assigneeName}` : ''}` : '') ||
        (json.member ? `${json.member.name} hired as ${json.member.level}` : '') ||
        (json.department ? `Department "${json.department.name}" created` : '') ||
        (json.review ? `Review recorded${json.review.rating != null ? ` (${json.review.rating}/5)` : ''}` : '') ||
        `Action ${name} done.`;
      setMessage({ ok: true, text: summary });
      setAction(null);
      setFields({});
      await load();
    } catch (err) {
      setMessage({ ok: false, text: String(err?.message || err) });
    } finally {
      setSaving(false);
    }
  };

  const seed = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/org', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'seed' }) });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Seed failed');
      setMessage({ ok: true, text: json.note || 'Seeded default org.' });
      await load();
    } catch (err) {
      setMessage({ ok: false, text: String(err?.message || err) });
    } finally {
      setSaving(false);
    }
  };

  const chart = data?.chart;
  const raw = data?.raw;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PanelLabel>Organisation</PanelLabel>
        <div className="flex items-center gap-2">
          {chart && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-1">{chart.totals?.departments} departments</span>
              <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-1">{chart.totals?.members} members</span>
              {chart.totals?.tasksOpen > 0 && <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-amber-300">{chart.totals.tasksOpen} open tasks</span>}
              <button type="button" onClick={seed} disabled={saving} className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/60 px-2 py-1 hover:bg-slate-700/60 disabled:opacity-50">
                <RefreshCw className={`h-3 w-3 ${saving ? 'animate-spin' : ''}`} /> Seed default
              </button>
              <button type="button" onClick={load} disabled={saving} className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/60 px-2 py-1 hover:bg-slate-700/60 disabled:opacity-50">
                <RefreshCw className="h-3 w-3" /> Refresh
              </button>
              <button type="button" onClick={runStandup} disabled={saving} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--pctg-primary)]/40 bg-[var(--pctg-primary)]/10 px-2 py-1 text-[var(--pctg-primary)] hover:bg-[var(--pctg-primary)]/15 disabled:opacity-50">
                <Activity className="h-3 w-3" /> Standup
              </button>
            </div>
          )}
        </div>
      </div>

      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">{error}</div>}
      {message && (
        <div className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-sm ${message.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/30 bg-rose-500/10 text-rose-300'}`}>
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage(null)} className="shrink-0 text-slate-500 hover:text-white"><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* Action bar */}
      <div className="flex flex-wrap items-center gap-2">
        {ACTIONS.map((a) => {
          const Icon = a.icon;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => { setAction(action === a.id ? null : a.id); setFields({}); }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${action === a.id ? 'border-[var(--pctg-primary)] bg-[var(--pctg-primary)]/15 text-white' : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:bg-slate-800'}`}
            >
              <Icon className="h-3.5 w-3.5" /> {a.label}
            </button>
          );
        })}
      </div>

      {action && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div className="mb-3 text-sm font-semibold text-white">{(ACTIONS.find((a) => a.id === action) || {}).label}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {ACTIONS.find((a) => a.id === action).fields.map(([key, label]) => (
              <label key={key} className="block text-xs">
                <span className="mb-1 block text-slate-400">{label}</span>
                <input
                  type="text"
                  value={fields[key] || ''}
                  onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-[var(--pctg-primary)]"
                />
              </label>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={saving} onClick={() => runAction(action, fields)} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pctg-primary)] bg-[var(--pctg-primary)]/15 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" /> {saving ? 'Working…' : 'Run'}
            </button>
            <button type="button" onClick={() => setAction(null)} className="rounded-lg border border-slate-700 px-4 py-1.5 text-xs text-slate-400 hover:bg-slate-800">Cancel</button>
          </div>
        </div>
      )}

      {loading && !chart && <div className="h-40 animate-pulse rounded-xl bg-slate-900/40" />}

      {/* Chain header */}
      {chart && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <PersonCard member={{ name: chart.owner?.name || 'Simon', level: 'owner', role: 'Oversight & direction' }} />
            <ArrowDown className="h-4 w-4 shrink-0 text-slate-400" />
            <PersonCard member={{ name: 'The Genie', level: 'genie', role: 'CEO / COO — runs the business, sets targets, delivers results' }} />
          </div>
        </div>
      )}

      {/* Departments */}
      {chart && (
        <div className="grid gap-3 md:grid-cols-2">
          {chart.departments.map((d) => {
            const open = openDept === d.id;
            return (
              <div key={d.id} className="rounded-xl border border-slate-800 bg-slate-950/60">
                <button type="button" onClick={() => setOpenDept(open ? null : d.id)} className="flex w-full items-center gap-3 p-3 text-left">
                  <Briefcase className="h-4 w-4 shrink-0 text-[var(--pctg-primary)]" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white">{d.name}</div>
                    {d.head && <div className="mt-0.5 text-xs text-slate-400">Senior Manager: {d.head.name}</div>}
                    {(() => {
                      // dept.headId points at the Senior Manager (verify-workforce-seed
                      // and opsLoop both read it that way), so the visible Head is the
                      // first member actually at level 'head'.
                      const h = d.team.find((m) => m.level === 'head');
                      return h ? <div className="text-xs text-slate-400">Head: {h.name}</div> : null;
                    })()}
                  </div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-500">{d.team.length} team</span>
                  {open ? <ChevronDown className="h-4 w-4 text-slate-500" /> : <ChevronRight className="h-4 w-4 text-slate-500" />}
                </button>
                {open && (
                  <div className="border-t border-slate-800 p-3">
                    {d.mandate && <p className="mb-3 text-xs leading-relaxed text-slate-400">{d.mandate}</p>}
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500">
                      <Users className="h-3 w-3" /> Chain of command
                    </div>
                    <TierGroup department={d} team={d.team} nameOf={nameOfMember} />
                    {d.team.length === 0 && !d.head && <div className="text-xs text-slate-500">No members yet — hire some.</div>}
                    {/* Anything the three tiers did not claim, so an unexpected level
                        can never be silently hidden by this grouping. */}
                    {(() => {
                      const unclaimed = d.team.filter((m) => !['senior', 'head', 'worker'].includes(m.level));
                      return unclaimed.length > 0 && (
                        <div className="mt-2 border-l-2 border-rose-500/40 pl-2">
                          <div className="mb-1 text-[10px] uppercase tracking-wider text-rose-300">Other levels</div>
                          <div className="space-y-1.5">
                            {unclaimed.map((m) => <PersonCard key={m.id} member={m} />)}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Standup */}
      {standup && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div className="mb-2 flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-[var(--pctg-primary)]" />
            <span className="text-sm font-semibold text-white">Company standup</span>
            <span className="ml-auto rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5 text-[10px] uppercase tracking-wider text-slate-400">live</span>
          </div>
          <pre className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">{standup}</pre>
        </div>
      )}

      {/* Open tasks */}
      {chart && (raw?.tasks || []).length > 0 && (
        <div>
          <PanelLabel>Delegated tasks</PanelLabel>
          <div className="space-y-2">
            {raw.tasks.map((t) => {
              const assignee = raw.members.find((m) => m.id === t.assigneeId);
              const dept = raw.departments.find((d) => d.id === t.deptId);
              return (
                <div key={t.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-sm">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wider ${t.status === 'done' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : t.status === 'assigned' ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-slate-700 bg-slate-800/60 text-slate-400'}`}>{t.status}</span>
                  <span className="min-w-0 flex-1 text-white">{t.title}</span>
                  {assignee && <span className="text-xs text-slate-400">→ {assignee.name}</span>}
                  {dept && <span className="text-[10px] uppercase tracking-wider text-slate-500">{dept.name}</span>}
                  <span className="text-[10px] uppercase tracking-wider text-slate-500">{t.priority}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
