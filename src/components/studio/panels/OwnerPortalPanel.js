'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity, Boxes, Brain, Briefcase, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Copy, Crown, Download,
  Gauge, HeartPulse, Lightbulb, ListChecks, Loader2, Megaphone, MessageSquareReply,
  Moon, RefreshCw, Rocket, Send, ShieldAlert, Sparkles, Sunrise, Target, TrendingUp,
  Users, VideoOff, Wrench, XCircle, Zap, AlertTriangle, Building2, Gamepad2, MapPin, ExternalLink,
} from 'lucide-react';
import { PanelLabel } from '../StudioUi';

const HEALTH_STYLES = {
  'all-up': { label: 'All apps up', cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  partial: { label: 'Partial outage', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  down: { label: 'All down', cls: 'border-rose-500/40 bg-rose-500/10 text-rose-300' },
  unknown: { label: 'Not checked yet', cls: 'border-slate-600/50 bg-slate-800/40 text-slate-400' },
};

const PRIORITY_STYLES = {
  HIGH: 'text-rose-300 border-rose-500/30 bg-rose-500/10',
  MEDIUM: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
  LOW: 'text-slate-300 border-slate-600/50 bg-slate-800/40',
};

function relativeTime(iso) {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60 * 1000) return 'just now';
  if (diff < 3600 * 1000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400 * 1000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

function Stat({ icon: Icon, label, value, sub, tone = 'text-white' }) {
  return (
    <div className="rounded-xl border border-white/10 bg-slate-900/70 p-3">
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-slate-400">
        <Icon className={`h-3.5 w-3.5 ${tone}`} /> {label}
      </div>
      <div className="mt-2 text-2xl font-bold text-white">{value}</div>
      {sub && <div className="mt-1 text-[11px] text-slate-400">{sub}</div>}
    </div>
  );
}

function Card({ children, className = '' }) {
  return <section className={`rounded-2xl border border-slate-800 bg-slate-900/60 p-4 ${className}`}>{children}</section>;
}

function SectionHeader({ icon: Icon, title, info, right }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="h-4 w-4 text-cyan-300" />
      <PanelLabel info={info}>{title}</PanelLabel>
      {right && <div className="ml-auto">{right}</div>}
    </div>
  );
}

function BriefCard({ brief, title, icon: Icon, onRegenerate, busy }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-[var(--pctg-primary)]" />
        <span className="text-sm font-semibold text-white">{title}</span>
        <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5 text-[10px] uppercase tracking-wider text-slate-400">
          {brief ? `last ${relativeTime(brief.at)}` : 'not generated yet'}
        </span>
        <button
          type="button"
          onClick={onRegenerate}
          disabled={busy}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1 text-[10px] font-medium text-slate-300 hover:text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Regenerate
        </button>
      </div>
      {brief?.body ? (
        <pre className="mt-3 whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs leading-relaxed text-slate-300">{brief.body}</pre>
      ) : (
        <div className="mt-3 text-xs text-slate-500">The <span className="font-mono">owner-brief</span> job writes this automatically at 9am and 7pm. You can also generate it now.</div>
      )}
    </div>
  );
}

function AppHealthCard({ app }) {
  if (!app) return null;
  const ok = app.ok;
  return (
    <div className={`rounded-xl border p-3 ${ok ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-rose-500/30 bg-rose-500/10'}`}>
      <div className="flex items-center gap-2">
        {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <XCircle className="h-4 w-4 text-rose-300" />}
        <span className="text-sm font-semibold text-white">{app.name}</span>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[9px] uppercase tracking-wider ${ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
          {ok ? `OK ${app.status}` : app.error || 'down'}
        </span>
      </div>
      <div className="mt-1 text-[11px] text-slate-400">
        {app.url} · {app.ms} ms
      </div>
      <div className="mt-1 text-[11px] text-slate-400">{app.hint}</div>
    </div>
  );
}

function EfficiencyMeter({ efficiency }) {
  if (!efficiency) return null;
  const score = efficiency.score || 0;
  return (
    <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
      <div className="flex items-center gap-3">
        <div className="relative h-20 w-20 shrink-0">
          <svg viewBox="0 0 36 36" className="h-20 w-20 -rotate-90">
            <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#1e293b" strokeWidth="4" />
            <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="var(--pctg-primary)" strokeWidth="4" strokeDasharray={`${score}, 100`} strokeLinecap="round" />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center text-xl font-bold text-white">{score}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">Genie efficiency</div>
          <div className="mt-1 text-[11px] text-slate-400">{efficiency.derivedFrom}</div>
          <div className="mt-2 space-y-1.5">
            {(efficiency.factors || []).map((f) => (
              <div key={f.label} className="flex items-center gap-2">
                <span className="w-44 truncate text-[11px] text-slate-400">{f.label}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                  <div className="h-full rounded-full bg-gradient-to-r from-[var(--pctg-primary)] to-cyan-400" style={{ width: `${Math.max(2, Math.min(100, f.value))}%` }} />
                </div>
                {f.count != null && <span className="w-8 text-right text-[10px] text-slate-500">{f.count}</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function CounterRow({ counters }) {
  const items = [
    { key: 'pcBuilderDownloads', label: 'PC Builder downloads', icon: Download },
    { key: 'externalAiBuilderUses', label: 'External AI Builder uses', icon: Rocket },
    { key: 'failedPurchaseAttempts', label: 'Failed purchase attempts', icon: ShieldAlert },
    { key: 'systemsBuilt', label: 'Systems built via AI Builder', icon: Wrench },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.key} className="rounded-xl border border-white/10 bg-slate-900/70 p-3">
            <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-slate-400">
              <Icon className="h-3.5 w-3.5 text-cyan-300" /> {item.label}
            </div>
            <div className="mt-2 text-2xl font-bold text-white">{counters?.[item.key] ?? 0}</div>
          </div>
        );
      })}
    </div>
  );
}

export default function OwnerPortalPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState({ systemName: '', systemPrice: '', systemSpecs: '', eventType: 'system-built', eventDelta: 1, b2bTitle: '', b2bStatus: 'open' });
  const [expandedTasks, setExpandedTasks] = useState({});

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/owner-portal');
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Unable to load owner portal');
      setData(json);
      setError('');
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => load({ silent: true }), 60000);
    return () => clearInterval(t);
  }, [load]);

  const runAction = async (action, payload = {}, opts = {}) => {
    setBusy(action);
    try {
      const res = await fetch('/api/owner-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Action failed');
      if (opts.after) opts.after(json);
      await load({ silent: true });
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 text-sm text-slate-300"><Sparkles className="h-4 w-4 animate-pulse text-[var(--pctg-primary)]" /> Loading Owner Portal…</div>;
  }

  if (error && !data) {
    return <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">{error}</div>;
  }

  const healthStyle = HEALTH_STYLES[data?.health?.summary] || HEALTH_STYLES.unknown;
  const genie = data?.genie || {};
  const workforce = data?.workforce || {};
  const leads = data?.leads || {};
  const outreach = data?.outreach || {};
  const partnerships = data?.partnerships || {};
  const adverts = data?.adverts || {};
  const published = data?.published || {};
  const autopilot = data?.autopilot || {};
  const briefs = data?.briefs || {};
  const systems = data?.builderSystems || [];
  const counters = data?.counters || {};
  const b2bInits = data?.b2bInitiatives || [];
  const jobList = workforce.jobs ? Object.values(workforce.jobs) : [];

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div className="rounded-[28px] border border-cyan-500/20 bg-gradient-to-br from-slate-900 via-slate-950 to-[#120d29] p-[1px] shadow-[0_20px_50px_rgba(12,18,40,0.45)]">
        <div className="rounded-[27px] bg-slate-950/80 p-5 backdrop-blur-sm">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-300">Owner Portal</p>
              <h3 className="mt-2 text-2xl font-semibold text-white flex items-center gap-2">
                <Crown className="h-6 w-6 text-[var(--pctg-primary)]" /> The business at a glance
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Live records only — no sample figures. Updated {relativeTime(data?.updatedAt)} · Last workforce tick {relativeTime(workforce.lastTickAt)} ({workforce.tickCount || 0} ticks, mode {workforce.mode})
              </p>
            </div>
            <div className="flex flex-col items-start gap-2 md:items-end">
              <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] ${healthStyle.cls}`}>
                <span className="relative flex h-2 w-2">
                  <span className={`absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-40`} />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
                </span>
                {healthStyle.label}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => runAction('refresh-health', {}, {})} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-white hover:border-[var(--pctg-primary)]/50 disabled:opacity-50">
                  {busy === 'refresh-health' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <HeartPulse className="h-3.5 w-3.5" />} Health check now
                </button>
                <button type="button" onClick={() => load({ silent: true })} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pctg-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#5448D0] disabled:opacity-50">
                  <RefreshCw className={`h-3.5 w-3.5 ${busy === 'load' ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Daily briefs */}
      <section className="grid gap-4 lg:grid-cols-2">
        <BriefCard
          title="Morning brief (9am)"
          icon={Sunrise}
          brief={briefs.morning}
          busy={busy === 'generate-brief-morning'}
          onRegenerate={() => runAction('generate-brief', { kind: 'morning', force: true }, {})}
        />
        <BriefCard
          title="Evening brief (7pm)"
          icon={Moon}
          brief={briefs.evening}
          busy={busy === 'generate-brief-evening'}
          onRegenerate={() => runAction('generate-brief', { kind: 'evening', force: true }, {})}
        />
      </section>

      {/* Manual actions needed — owner-only items, sorted by priority */}
      {data?.manualActions && data.manualActions.length > 0 && (
        <Card>
          <SectionHeader icon={AlertTriangle} title="Manual actions needed" info="Items the Genie cannot handle alone — outreach leads, OEM/partnership applications, OAuth re-consents, blockers waiting on the owner. Sorted by priority." />
          <div className="mt-3 space-y-2">
            {data.manualActions.slice(0, 12).map((a, i) => {
              const priStyle = PRIORITY_STYLES[a.priority] || PRIORITY_STYLES.LOW;
              const KIcon = a.kind === 'outreach' ? MessageSquareReply : a.kind === 'partnership' ? Briefcase : a.kind === 'blocker' ? ShieldAlert : Wrench;
              return (
                <div key={a.id || i} className="rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <KIcon className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                    <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${priStyle}`}>{a.priority}</span>
                    <span className="truncate text-xs font-medium text-slate-200">{a.title}</span>
                    <span className="ml-auto text-[10px] text-slate-500">{a.kind}</span>
                  </div>
                  {a.detail && <div className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-400">{a.detail.slice(0, 200)}{a.detail.length > 200 ? '…' : ''}</div>}
                  <div className="mt-2 flex items-center gap-3">
                    {a.at && <span className="text-[10px] text-slate-500">{relativeTime(a.at)}</span>}
                    {a.url ? (
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[var(--pctg-primary)] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#5448D0]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> {a.action || 'Open source'}
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setExpandedTasks((prev) => ({ ...prev, [`action:${a.id || i}`]: !prev[`action:${a.id || i}`] }))}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                      >
                        {expandedTasks[`action:${a.id || i}`] ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        {expandedTasks[`action:${a.id || i}`] ? 'Hide' : 'Recommended action'}
                      </button>
                    )}
                  </div>
                  {!a.url && expandedTasks[`action:${a.id || i}`] && (
                    <div className="mt-2 rounded-lg border border-cyan-500/20 bg-slate-950/60 p-3">
                      <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Recommended action</div>
                      <div className="mt-1 text-sm font-medium text-white">{a.action}</div>
                      {a.detail && <div className="mt-2 whitespace-pre-wrap rounded-md border border-slate-800 bg-slate-900/70 p-2 text-[11px] leading-relaxed text-slate-300">{a.detail}</div>}
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(`${a.title}\n\n${a.action}\n\n${a.detail || ''}`).catch(() => {})}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-white hover:border-[var(--pctg-primary)]/50"
                      >
                        <Copy className="h-3 w-3" /> Copy to clipboard
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Genie work plan */}
      <Card>
        <SectionHeader icon={ClipboardList} title="What the Genie is working on" info="Current focus, queued priorities and recent completions from docs/genie-state.json." />
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Current focus</div>
          <div className="mt-1 text-sm text-slate-200">{String(genie.focus?.task || 'No focus task set — open the Home tab to set one.').slice(0, 300)}</div>
          {genie.focus?.project && <div className="mt-1 text-[11px] text-slate-500">Project: {genie.focus.project} · Priority: {genie.focus.priority || '—'}</div>}
          {genie.focus?.nextStep && <div className="mt-1 text-[11px] text-slate-400">Next step: {String(genie.focus.nextStep).slice(0, 160)}</div>}
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Queued plan</div>
            <div className="mt-2 space-y-2">
              {(genie.queuedTasks || []).length === 0 && <div className="text-xs text-slate-500">Nothing queued.</div>}
              {(genie.queuedTasks || []).map((t, i) => {
                const pri = String(t.priority || '').toUpperCase();
                const style = PRIORITY_STYLES[pri] || PRIORITY_STYLES.LOW;
                return (
                  <div key={i} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs text-slate-300">
                    <span className={`mr-2 rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${style}`}>{pri || 'task'}</span>
                    {String(t.title || t.task || t.name || JSON.stringify(t)).slice(0, 140)}
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Completed by agents</div>
            <div className="mt-2 space-y-2">
              {(genie.completedTasks || []).length === 0 && <div className="text-xs text-slate-500">No completions recorded yet.</div>}
              {(genie.completedTasks || []).map((t, i) => {
                const key = `task:${i}`;
                const expanded = expandedTasks[key];
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setExpandedTasks((prev) => ({ ...prev, [key]: !prev[key] }))}
                    className="w-full rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-left text-xs"
                  >
                    <div className="flex items-center gap-2">
                      {expanded ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span className="font-medium text-slate-200">{String(t.task || t.title || 'Completed task').slice(0, 110)}</span>
                      {t.doneAt && <span className="ml-auto text-[10px] text-slate-500">{relativeTime(t.doneAt)}</span>}
                    </div>
                    {!expanded && t.outcome && <div className="mt-1 pl-5 text-slate-500">{String(t.outcome).slice(0, 120)}{String(t.outcome).length > 120 ? '…' : ''}</div>}
                    {expanded && (
                      <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                        {t.outcome && <div className="text-slate-300"><span className="font-medium text-slate-200">Outcome:</span> {String(t.outcome)}</div>}
                        {t.note && <div className="whitespace-pre-wrap text-slate-400"><span className="font-medium text-slate-200">Detail:</span> {String(t.note)}</div>}
                        {t.doneAt && <div className="text-[10px] text-slate-500">Completed {new Date(t.doneAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</div>}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {jobList.length > 0 && (
          <div className="mt-4">
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Workforce jobs — latest result per job (click to see history)</div>
            <div className="mt-2 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {jobList.map((job) => {
                const status = job.status || 'idle';
                const lastNote = job.lastNote || job.lastResult?.note || '';
                const key = `job:${job.id}`;
                const expanded = expandedTasks[key];
                const history = job.history || [];
                return (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => setExpandedTasks((prev) => ({ ...prev, [key]: !prev[key] }))}
                    className={`rounded-lg border px-3 py-2 text-left text-xs ${status === 'error' ? 'border-rose-500/30 bg-rose-500/10' : 'border-slate-800 bg-slate-900/50'}`}
                  >
                    <div className="flex items-center gap-2">
                      {expanded ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                      <span className="font-semibold text-slate-200">{job.name}</span>
                      <span className={`ml-auto rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${status === 'done' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : status === 'error' ? 'border-rose-500/30 bg-rose-500/10 text-rose-300' : 'border-slate-700 bg-slate-800/60 text-slate-400'}`}>{status}</span>
                    </div>
                    <div className="mt-1 truncate text-slate-500">{lastNote || `last ran ${relativeTime(job.lastRunAt)}`}</div>
                    {expanded && history.length > 0 && (
                      <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-slate-800 bg-slate-950/60 p-2">
                        {history.slice().reverse().slice(0, 20).map((h, i) => (
                          <div key={i} className="text-[10px]">
                            <span className="text-slate-500">{h.at ? new Date(h.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}</span>{' '}
                            <span className={`rounded-full border px-1 py-px text-[8px] uppercase tracking-wider ${h.status === 'done' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : h.status === 'error' ? 'border-rose-500/30 bg-rose-500/10 text-rose-300' : 'border-slate-700 bg-slate-800/60 text-slate-400'}`}>{h.status}</span>{' '}
                            <span className="text-slate-400">{h.mode}</span>
                            <div className="mt-0.5 text-slate-500">{h.note || h.result || ''}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* App health */}
      <Card>
        <SectionHeader icon={HeartPulse} title="App health indicators" info="Live status checks against each product's public endpoint (cached for 10 minutes)." right={<span className="text-[10px] uppercase tracking-wider text-slate-500">checked {relativeTime(data?.health?.checkedAt)}</span>} />
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {Object.entries(data?.health?.apps || {}).map(([id, app]) => <AppHealthCard key={id} app={app} />)}
          {!data?.health?.apps && <div className="text-xs text-slate-500">Click "Health check now" to run the first check.</div>}
        </div>
      </Card>

      {/* Efficiency + self improvement */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionHeader icon={Gauge} title="Genie efficiency meter" info="Weighted score from live records: workforce reliability, leads, outreach, campaign publishes and completed improvements." />
          <div className="mt-4"><EfficiencyMeter efficiency={data?.efficiency} /></div>
        </Card>
        <Card>
          <SectionHeader icon={Lightbulb} title="Ideas & self-improvements carried out" info="From .local/self-improve.json — tracked by the Genie's self-upgrade loop." />
          <div className="mt-4 space-y-2">
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs">
              <Brain className="h-4 w-4 text-violet-300" />
              <span className="text-slate-300">Self-improvement review</span>
              <span className="ml-auto text-slate-500">{relativeTime(data?.selfImprove?.reviewAt)}</span>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs">
              <TrendingUp className="h-4 w-4 text-cyan-300" />
              <span className="truncate text-slate-300">{data?.selfImprove?.webResearchTopic || 'No web research topic recorded yet.'}</span>
              <span className="ml-auto text-slate-500">{relativeTime(data?.selfImprove?.webResearchAt)}</span>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs">
              <Activity className="h-4 w-4 text-emerald-300" />
              <span className="text-slate-300">Market + competitor intel</span>
              <span className="ml-auto text-slate-500">{relativeTime(data?.selfImprove?.modelIntelAt)}</span>
            </div>
          </div>
        </Card>
      </div>

      {/* Adverts + where launched */}
      <Card>
        <SectionHeader icon={Megaphone} title="Adverts created & launch status" info="Recent advert jobs from public/adverts/history.json + published posts by platform." />
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Recent adverts ({adverts.total || 0} total)</div>
            <div className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
              {(adverts.list || []).map((a) => (
                <div key={a.id} className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/50 p-2">
                  {a.url ? (
                    <video src={a.url} className="h-14 w-24 shrink-0 rounded-md border border-slate-700 bg-slate-950 object-cover" preload="metadata" muted playsInline />
                  ) : (
                    <div title={a.fileMissing ? 'Video file no longer on disk' : ''} className="flex h-14 w-24 shrink-0 items-center justify-center rounded-md border border-slate-800 bg-slate-950">
                      <VideoOff className="h-4 w-4 text-slate-600" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-xs text-slate-300">{String(a.prompt || 'Advert').slice(0, 110)}</div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${a.status === 'done' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/30 bg-rose-500/10 text-rose-300'}`}>{a.status}</span>
                      <span className="text-[10px] text-slate-500">{relativeTime(a.at)}</span>
                    </div>
                  </div>
                </div>
              ))}
              {(adverts.list || []).length === 0 && <div className="text-xs text-slate-500">No advert jobs yet — create one in Advert Studio.</div>}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Where launched ({published.total || 0} posts)</div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {Object.entries(published.platforms || {}).map(([platform, count]) => (
                <div key={platform} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Send className="h-3.5 w-3.5 text-cyan-300" />
                    <span className="text-slate-300">{platform}</span>
                    <span className="ml-auto font-mono text-slate-400">{count}</span>
                  </div>
                </div>
              ))}
              {Object.keys(published.platforms || {}).length === 0 && <div className="text-xs text-slate-500">Nothing published yet.</div>}
            </div>
            <div className="mt-3 text-[10px] uppercase tracking-[0.18em] text-slate-500">Campaign engine</div>
            <div className="mt-2 flex gap-2">
              <div className="flex-1 rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-center text-xs">
                <div className="text-lg font-bold text-white">{autopilot.campaigns || 0}</div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Campaigns</div>
              </div>
              <div className="flex-1 rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-center text-xs">
                <div className="text-lg font-bold text-white">{autopilot.publishes || 0}</div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Publishes</div>
              </div>
            </div>
            <div className="mt-2 text-[11px] text-slate-500">Last campaign {relativeTime(autopilot.lastCampaignAt)} · last publish {relativeTime(autopilot.lastPublishAt)}</div>
          </div>
        </div>
      </Card>

      {/* Leads + responses */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionHeader icon={Users} title="Scouted leads" info="Buyer-intent leads filed in public/leads/leads.csv by the lead sweep + group scout, grouped into business categories." right={<span className="text-[10px] uppercase tracking-wider text-slate-500">{leads.count || 0} total</span>} />
          <div className="mt-4 grid grid-cols-3 gap-3">
            <Stat icon={Target} label="Hot leads" value={leads.hotLeads || 0} tone="text-rose-300" />
            <Stat icon={ListChecks} label="By status" value={Object.keys(leads.byStatus || {}).length ? Object.entries(leads.byStatus || {}).map(([k, v]) => `${k}:${v}`).join(' · ') : '—'} sub="new · contacted · won · lost" />
            <Stat icon={Users} label="Total" value={leads.count || 0} />
          </div>
          <div className="mt-4 space-y-3">
            {(leads.categories || []).map((cat) => {
              const CatIcon = cat.id === 'new-pc-build' ? Gamepad2 : cat.id === 'pctg-local-service' ? MapPin : cat.id === 'pc-optimizer' ? Gauge : cat.id === 'pctg-business' ? Building2 : cat.id === 'crimson-os' ? Crown : ListChecks;
              return (
                <div key={cat.id} className="rounded-xl border border-slate-800 bg-slate-900/50">
                  <div className="flex items-center gap-2 px-3 py-2">
                    <CatIcon className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                    <span className="text-xs font-semibold text-slate-200">{cat.label}</span>
                    <span className="ml-auto rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5 text-[9px] font-medium text-slate-300">{cat.count}</span>
                  </div>
                  {cat.leads && cat.leads.length > 0 && (
                    <div className="border-t border-slate-800/60 px-3 py-2 space-y-1.5">
                      {cat.leads.slice(0, 4).map((l, i) => {
                        const row = (
                          <>
                            <span className="font-mono text-slate-500">{l.date}</span>
                            <span className="truncate text-slate-300">{l.platform}</span>
                            <span className="truncate text-slate-400">{l.leadName}</span>
                            {l.score != null && <span className="ml-auto shrink-0 text-slate-500">score {l.score}</span>}
                            {l.url && <ExternalLink className="ml-auto h-3 w-3 shrink-0 text-cyan-400" />}
                          </>
                        );
                        return l.url ? (
                          <a key={i} href={l.url} target="_blank" rel="noreferrer" className="block rounded-md px-1 py-0.5 text-[11px] hover:bg-slate-800/60">
                            <div className="flex items-center gap-2">
                              {row}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2">
                              <span className="truncate font-mono text-[10px] text-cyan-500/80 hover:text-cyan-300" title={l.url}>{l.url}</span>
                              {l.groupName && <span className="ml-auto truncate text-[10px] text-slate-500">{l.groupName}</span>}
                            </div>
                          </a>
                        ) : (
                          <div key={i} className="flex items-center gap-2 px-1 py-0.5 text-[11px]">
                            {row}
                          </div>
                        );
                      })}
                      {cat.leads.length > 4 && <div className="text-[10px] text-slate-500">+{cat.leads.length - 4} more</div>}
                    </div>
                  )}
                  {(!cat.leads || cat.leads.length === 0) && (
                    <div className="border-t border-slate-800/60 px-3 py-1.5 text-[11px] text-slate-500">No leads in this category yet.</div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        <Card>
          <SectionHeader icon={MessageSquareReply} title="Lead responses / outreach" info="Staged + sent outreach messages from .local/outreach.json (auto-sent via WhatsApp/Messenger where connected)." />
          <div className="mt-4 grid grid-cols-4 gap-3">
            <Stat icon={Send} label="Ready" value={outreach.ready || 0} tone="text-amber-300" />
            <Stat icon={CheckCircle2} label="Sent" value={outreach.sent || 0} tone="text-emerald-300" />
            <Stat icon={ShieldAlert} label="Failed" value={outreach.errored || 0} tone="text-rose-300" />
            <Stat icon={Users} label="Needs action" value={outreach.needsAction || 0} />
          </div>
          <div className="mt-3 text-[10px] uppercase tracking-[0.18em] text-slate-500">Recent</div>
          <div className="mt-2 max-h-52 space-y-1.5 overflow-y-auto pr-1">
            {(outreach.recent || []).map((it) => (
              <div key={it.id} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-1.5 text-[11px]">
                <div className="flex items-center gap-2">
                  <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${it.status === 'sent' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : it.status === 'error' ? 'border-rose-500/30 bg-rose-500/10 text-rose-300' : 'border-slate-700 bg-slate-800/60 text-slate-400'}`}>{it.status}</span>
                  <span className="text-slate-400">{it.channel}</span>
                  <span className="ml-auto text-slate-600">{relativeTime(it.createdAt)}</span>
                </div>
                <div className="mt-1 truncate text-slate-400">{String(it.message || '').slice(0, 100)}</div>
              </div>
            ))}
            {(outreach.recent || []).length === 0 && <div className="text-xs text-slate-500">No outreach staged yet.</div>}
          </div>
        </Card>
      </div>

      {/* AI Builder systems + CSV */}
      <Card>
        <SectionHeader icon={Boxes} title="Systems built with the AI Builder" info="Real systems the auto-reply + workforce engines have produced, plus your manual log. Exports to a daily CSV for the webstore catalog." />
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <div className="flex items-center gap-2">
              <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Logged systems</div>
              <button
                type="button"
                onClick={() => runAction('export-csv', {}, {})}
                disabled={!!busy}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-white hover:border-[var(--pctg-primary)]/50 disabled:opacity-50"
              >
                {busy === 'export-csv' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />} Export daily CSV
              </button>
            </div>
            <div className="mt-2 max-h-64 space-y-2 overflow-y-auto pr-1">
              {systems.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/50 p-2">
                  {s.imageUrl ? (
                    <img src={s.imageUrl} alt="" className="h-12 w-20 shrink-0 rounded-md border border-slate-700 bg-slate-950 object-cover" />
                  ) : (
                    <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-700 bg-slate-950 text-slate-600"><Wrench className="h-4 w-4" /></div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-slate-200">{s.name}</div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">{s.specs || '—'}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-white">{s.completePrice != null ? `£${Number(s.completePrice).toFixed(2)}` : '—'}</div>
                    <div className="text-[10px] text-slate-500">{(s.at || '').slice(0, 10)}</div>
                  </div>
                </div>
              ))}
              {systems.length === 0 && <div className="text-xs text-slate-500">No systems logged yet — add one below or let the workforce log its builds.</div>}
            </div>
            {data?.lastCsvExport && (
              <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Last export: {data.lastCsvExport.file} ({data.lastCsvExport.rows} rows)
                <a href={data.lastCsvExport.file} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1 text-[11px] text-white hover:border-[var(--pctg-primary)]/50">
                  <Download className="h-3 w-3" /> Download
                </a>
              </div>
            )}
          </div>
          <div className="space-y-3">
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Log a system</div>
              <div className="mt-2 space-y-2">
                <input value={form.systemName} onChange={(e) => setForm((p) => ({ ...p, systemName: e.target.value }))} placeholder="System name (e.g. Ryzen 5 5500 + RX 6600)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                <div className="flex gap-2">
                  <input value={form.systemPrice} onChange={(e) => setForm((p) => ({ ...p, systemPrice: e.target.value }))} placeholder="Complete £ price" className="w-1/2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                  <input value={form.systemSpecs} onChange={(e) => setForm((p) => ({ ...p, systemSpecs: e.target.value }))} placeholder="Specs (CPU/GPU/RAM…)" className="w-1/2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    runAction('log-system', { name: form.systemName, completePrice: Number(form.systemPrice) || null, specs: form.systemSpecs }, {});
                    setForm((p) => ({ ...p, systemName: '', systemPrice: '', systemSpecs: '' }));
                  }}
                  disabled={!form.systemName.trim() || busy === 'log-system'}
                  className="w-full rounded-lg bg-[var(--pctg-primary)] px-3 py-2 text-xs font-semibold text-white hover:bg-[#5448D0] disabled:opacity-50"
                >
                  {busy === 'log-system' ? <Loader2 className="h-3.5 w-3.5 animate-spin inline mr-1.5" /> : <Wrench className="h-3.5 w-3.5 inline mr-1.5" />} Log system
                </button>
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Record a counter event</div>
              <div className="mt-2 space-y-2">
                <select value={form.eventType} onChange={(e) => setForm((p) => ({ ...p, eventType: e.target.value }))} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                  <option value="system-built">System built via AI Builder</option>
                  <option value="pc-builder-download">PC Builder download</option>
                  <option value="external-builder-use">External AI Builder use</option>
                  <option value="failed-purchase">Failed purchase attempt</option>
                </select>
                <div className="flex gap-2">
                  <input value={form.eventDelta} onChange={(e) => setForm((p) => ({ ...p, eventDelta: Number(e.target.value) || 1 }))} type="number" min="1" className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                  <button
                    type="button"
                    onClick={() => runAction('record-event', { type: form.eventType, delta: form.eventDelta }, {})}
                    disabled={busy === 'record-event'}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-white hover:border-[var(--pctg-primary)]/50 disabled:opacity-50"
                  >
                    {busy === 'record-event' ? <Loader2 className="h-3.5 w-3.5 animate-spin inline mr-1.5" /> : <Zap className="h-3.5 w-3.5 inline mr-1.5" />} Record
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-4"><CounterRow counters={counters} /></div>
      </Card>

      {/* B2B + Partnerships + Finance */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionHeader icon={Briefcase} title="B2B status — Crimson OS" info="Crimson OS B2B initiatives + outreach; B2B uses the B2B brand vertical." />
          <div className="mt-4 space-y-2">
            {(b2bInits || []).map((item) => (
              <div key={item.id} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${item.status === 'done' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : item.status === 'in-progress' ? 'border-amber-500/30 bg-amber-500/10 text-amber-300' : 'border-slate-700 bg-slate-800/60 text-slate-400'}`}>{item.status}</span>
                  <span className="font-medium text-slate-200">{item.title}</span>
                  <button type="button" onClick={() => runAction('b2b-update', { id: item.id, status: item.status === 'open' ? 'in-progress' : item.status === 'in-progress' ? 'done' : 'open' }, {})} className="ml-auto text-[10px] text-slate-500 hover:text-white">next →</button>
                </div>
                {item.note && <div className="mt-1 text-slate-500">{item.note}</div>}
              </div>
            ))}
            {(b2bInits || []).length === 0 && <div className="text-xs text-slate-500">No B2B initiatives tracked yet.</div>}
          </div>
          <div className="mt-3 flex gap-2">
            <input value={form.b2bTitle} onChange={(e) => setForm((p) => ({ ...p, b2bTitle: e.target.value }))} placeholder="New initiative (e.g. IT provider outreach)" className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
            <button type="button" onClick={() => { runAction('b2b-add', { title: form.b2bTitle, status: form.b2bStatus }, {}); setForm((p) => ({ ...p, b2bTitle: '' })); }} disabled={!form.b2bTitle.trim() || busy === 'b2b-add'} className="rounded-lg bg-[var(--pctg-primary)] px-3 py-2 text-xs font-semibold text-white hover:bg-[#5448D0] disabled:opacity-50">Add</button>
          </div>
        </Card>

        <Card>
          <SectionHeader icon={TrendingUp} title="Finance, assets & partnerships gathering" info="Partnership/funding pipeline from .local/partnerships.json — OEM partnerships, funding routes, client finance and affiliates." />
          <div className="mt-4 grid grid-cols-4 gap-2">
            {(Object.entries(partnerships.byType || {})).map(([type, count]) => (
              <div key={type} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-center text-xs">
                <div className="text-lg font-bold text-white">{count}</div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">{type}</div>
              </div>
            ))}
            {Object.keys(partnerships.byType || {}).length === 0 && <div className="col-span-4 text-xs text-slate-500">No partnership targets seeded.</div>}
          </div>
          <div className="mt-3 text-[10px] uppercase tracking-[0.18em] text-slate-500">Pipeline status</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(partnerships.byStatus || {}).map(([status, count]) => (
              <span key={status} className="rounded-full border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-[11px] text-slate-300">{status}: <b className="text-white">{count}</b></span>
            ))}
            <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-[11px] text-slate-300">total: <b className="text-white">{partnerships.total || 0}</b></span>
          </div>
          <div className="mt-3 text-[10px] uppercase tracking-[0.18em] text-slate-500">Top targets</div>
          <div className="mt-2 space-y-1.5">
            {(partnerships.pipeline || []).map((p) => (
              <div key={p.id} className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-1.5 text-[11px]">
                <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${p.status === 'done' || p.status === 'replied' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : p.status === 'sent' ? 'border-sky-500/30 bg-sky-500/10 text-sky-300' : p.status === 'prepared' ? 'border-amber-500/30 bg-amber-500/10 text-amber-300' : 'border-slate-700 bg-slate-800/60 text-slate-400'}`}>{p.status}</span>
                <span className="truncate text-slate-300">{p.name}</span>
                <span className="ml-auto text-slate-500">{p.type}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
    </div>
  );
}