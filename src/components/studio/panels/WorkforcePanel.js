'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, Brain, ChevronDown, ChevronRight, Clock, Cpu, Crown, FlaskConical, Gamepad2, Gauge, Handshake, Megaphone, MemoryStick, Play, RefreshCw, Send, Server, Sparkles, Users, Zap } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';

const JOB_ICONS = { 'leads-sweep': Users, 'market-pulse': Activity, 'rd-scout': FlaskConical, 'self-plan': Brain, 'auto-campaign': Megaphone, 'outreach-send': Send, 'partnership-prep': Handshake, 'owner-brief': Crown };

// 'unattended' is the 00:00-09:00 window: the Boss is asleep and the machine is
// free, so every agent, manager and worker runs at full output.
const MODE_STYLES = {
  unattended: { label: 'Unattended - full output', color: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300', bar: 'from-cyan-500 to-blue-500', note: 'Automated window 00:00-09:00. Nobody is using the machine, so the whole workforce runs at full output. Jobs needing your authorisation are held back for you.' },
  gaming: { label: 'Gaming mode', color: 'border-rose-500/30 bg-rose-500/10 text-rose-300', bar: 'from-rose-500 to-orange-500', note: 'Light work only: lead + market monitoring and planning. Heavy jobs paused to keep your games running smoothly.' },
  idle: { label: 'Idle — max output', color: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300', bar: 'from-emerald-500 to-teal-500', note: 'Machine is quiet, so the workforce is running at full output: campaigns, generation and sweeps.' },
  active: { label: 'Active — balanced', color: 'border-sky-500/30 bg-sky-500/10 text-sky-300', bar: 'from-sky-500 to-indigo-500', note: 'The machine is in use, so the workforce runs lighter jobs at a sensible pace.' },
};

const JOB_STATUS_STYLES = {
  running: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  done: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  error: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  skipped: 'border-slate-600/50 bg-slate-800/40 text-slate-400',
  idle: 'border-slate-700 bg-slate-800/50 text-slate-400',
};

function relativeTime(iso) {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60 * 1000) return 'just now';
  if (diff < 3600 * 1000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400 * 1000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

function uptimeLabel(min) {
  if (!min) return '—';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${min % 60}m`;
}

/**
 * WHERE A GPU NUMBER CAME FROM, AND HOW OLD IT IS.
 *
 * The Boss reported this panel saying "No nvidia-smi detected" on a machine that has
 * a working nvidia-smi and an RTX 5060 Ti. The probe runs inside the aigen_app Linux
 * container, which has neither the binary nor /dev/nvidia*, so it could not see a GPU
 * that plainly exists - and the old label stated that as a fact about the MACHINE.
 *
 * So a reading now has to say where it came from. "via host bridge, 4s ago" is a fact
 * the operator can check; "live" is not, when the sample crossed a process boundary.
 * A stale sample is called stale rather than drawn as though it were current.
 */
function GpuProvenance({ gpu }) {
  if (!gpu) return null;
  const bridged = gpu.source === 'host-bridge';
  const age = gpu.ageSec;
  const ageText = bridged && age !== null && age !== undefined ? `${age}s ago` : null;

  if (gpu.stale) {
    return (
      <div className="mt-1 text-[11px] font-medium text-amber-300">
        Stale reading{ageText ? ` (${ageText})` : ''} — GPU data is not current
      </div>
    );
  }

  return (
    <div className="mt-1 text-[11px] text-slate-500">
      {gpu.name ? `${gpu.name} · ` : ''}
      {bridged ? 'via host bridge' : 'direct read'}
      {ageText ? ` · ${ageText}` : ''}
    </div>
  );
}

/**
 * WHY THERE IS NO GPU NUMBER. Names the boundary the GPU disappeared at instead of
 * asserting the machine has none - which is the claim that was wrong.
 */
function GpuInvisibleReason({ reason }) {
  if (!reason) return null;
  return (
    <div className="mt-1 text-[11px] leading-relaxed text-slate-500">{reason}</div>
  );
}

function UsageBar({ value, max = 100, color = 'from-violet-500 to-indigo-500' }) {
  const pct = Math.max(0, Math.min(100, max ? (value / max) * 100 : 0));
  return (
    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
      <div className={`h-full rounded-full bg-gradient-to-r ${color}`} style={{ width: `${Math.max(3, pct)}%` }} />
    </div>
  );
}

function JobCard({ job, expanded, onToggle, onRunJob, runningJobId }) {
  const Icon = JOB_ICONS[job.id] || Zap;
  const status = job.status || 'idle';
  const isJobRunning = runningJobId === job.id || status === 'running';
  const last = job.lastResult;
  const detail = job.delivery?.summary||(last ? (last.note || last.error || '') : job.lastNote || '');

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 transition-colors hover:border-slate-700">
      <div className="flex w-full items-center gap-3 p-3">
        <button type="button" onClick={onToggle} className="flex flex-1 items-center gap-3 text-left min-w-0">
          <Icon className="h-4 w-4 shrink-0 text-[var(--pctg-primary)]" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-white">{job.name}</span>
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${JOB_STATUS_STYLES[status] || JOB_STATUS_STYLES.idle}`}>
                {status === 'running' && <RefreshCw className="h-3 w-3 animate-spin" />}
                {'run: '+status}
              </span>
              {job.delivery&&<span className="rounded-full border border-slate-600 px-2 py-0.5 text-[10px] uppercase text-slate-200">{job.delivery.state}</span>}
              {job.requiresManualStart&&<span className="text-[10px] uppercase text-amber-200">Manual start required</span>}
              <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5 text-[10px] uppercase tracking-wider text-slate-400">last {relativeTime(job.lastRunAt)}</span>
            </div>
            <div className="mt-1 truncate text-xs text-slate-400">{job.desc}</div>
          </div>
        </button>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onRunJob?.(job.id)}
            disabled={isJobRunning}
            title="Execute this specific workforce job immediately"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-white hover:border-[var(--pctg-primary)] hover:text-cyan-300 disabled:opacity-50 transition-colors"
          >
            {runningJobId === job.id ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 fill-current text-[var(--pctg-primary)]" />}
            <span className="hidden sm:inline">Run now</span>
          </button>
          <button type="button" onClick={onToggle} className="flex items-center text-slate-500 hover:text-slate-300 p-1">
            <span className="hidden text-[10px] uppercase tracking-wider md:inline mr-1">{job.allowedModes?.join(' / ')}</span>
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-slate-800 px-4 py-3">
          {detail && <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-300 leading-relaxed">{detail}</div>}
          <div className="mt-3 space-y-2">
            {(job.history || []).length === 0 && <div className="text-xs text-slate-500">No runs recorded yet — click "Run now" or wait for the next tick.</div>}
            {(job.history || []).map((h, i) => (
              <div key={i} className="flex items-start gap-3 rounded-lg border border-slate-800/70 bg-slate-900/40 px-3 py-2 text-xs">
                <span className="shrink-0 font-mono text-[11px] text-slate-500">{relativeTime(h.at)}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${JOB_STATUS_STYLES[h.status] || JOB_STATUS_STYLES.idle}`}>{h.status}</span>
                    <span className="text-[10px] uppercase tracking-wider text-slate-500">{h.mode || ''}</span>
                  </div>
                  <div className="mt-1 text-slate-300">{h.note}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function WorkforcePanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [runningJobId, setRunningJobId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/workforce');
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Unable to load workforce status');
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
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  const trigger = async (force) => {
    setRunning(true);
    try {
      const res = await fetch(`/api/workforce${force ? '?force=1' : ''}`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Tick failed');
      await load();
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setRunning(false);
    }
  };

  const triggerSingleJob = async (jobId) => {
    setRunningJobId(jobId);
    try {
      const res = await fetch(`/api/workforce?job=${encodeURIComponent(jobId)}`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || `Job ${jobId} failed`);
      await load();
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setRunningJobId(null);
    }
  };

  if (loading) {
    return <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 text-sm text-slate-300"><Sparkles className="h-4 w-4 animate-pulse text-[var(--pctg-primary)]" /> Loading Workforce…</div>;
  }

  if (error && !data) {
    return <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">{error}</div>;
  }

  const mode = data?.mode || 'idle';
  const modeStyle = MODE_STYLES[mode] || MODE_STYLES.idle;
  const probe = data?.probe || {};
  // Shape-guard: a failed poll can leave data.jobs as a non-object, and
  // Object.values() on that throws during render.
  const jobs = (data?.jobs && typeof data.jobs === 'object') ? data.jobs : {};
  const jobList = Object.values(jobs);

  return (
    <div className="space-y-6">
      <div className={`rounded-[28px] border bg-gradient-to-br p-[1px] shadow-[0_20px_50px_rgba(12,18,40,0.45)] ${modeStyle.color.split(' ')[0]}`}>
        <div className="rounded-[27px] bg-slate-950/85 p-5 backdrop-blur-sm">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-300">Autopilot workforce</p>
              <h3 className="mt-2 text-2xl font-semibold text-white flex items-center gap-2">
                <Server className="h-6 w-6 text-[var(--pctg-primary)]" /> {modeStyle.label}
              </h3>
              <p className="mt-1 text-xs text-slate-400">{data?.modeReason || modeStyle.note}</p>
            </div>
            <div className="flex flex-col items-start gap-2 md:items-end">
              <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] ${modeStyle.color}`}>
                <span className="relative flex h-2 w-2">
                  <span className={`absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-40`} />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
                </span>
                Live
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => trigger(false)} disabled={running || data?.busy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-white hover:border-[var(--pctg-primary)]/50 disabled:opacity-50">
                  <RefreshCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} /> Run cycle now
                </button>
                <button type="button" onClick={() => trigger(true)} disabled={running} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pctg-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#5448D0] disabled:opacity-50">
                  <Zap className="h-3.5 w-3.5" /> Force all jobs
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-violet-500/15 to-indigo-500/10 p-3">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-slate-400"><Cpu className="h-3.5 w-3.5 text-violet-300" /> CPU</div>
              <div className="mt-2 text-2xl font-bold text-white">{probe.cpuPct ?? 0}%</div>
              <UsageBar value={probe.cpuPct || 0} color="from-violet-500 to-indigo-500" />
            </div>
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-cyan-500/15 to-sky-500/10 p-3">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-slate-400"><MemoryStick className="h-3.5 w-3.5 text-cyan-300" /> RAM</div>
              <div className="mt-2 text-2xl font-bold text-white">{probe.ramUsedGB ?? 0}<span className="text-sm font-medium text-slate-400"> / {probe.ramTotalGB ?? 0} GB</span></div>
              <UsageBar value={probe.ramUsedGB || 0} max={probe.ramTotalGB || 1} color="from-cyan-500 to-sky-500" />
            </div>
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-emerald-500/15 to-teal-500/10 p-3">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-slate-400"><Gauge className="h-3.5 w-3.5 text-emerald-300" /> GPU</div>
              {probe.gpu ? (
                <>
                  <div className="mt-2 text-2xl font-bold text-white">{probe.gpu.utilPct ?? 0}%</div>
                  <div className="mt-1 text-[11px] text-slate-400">{probe.gpu.tempC ?? 0}°C · {((probe.gpu.memUsedMB || 0) / 1024).toFixed(1)}/{((probe.gpu.memTotalMB || 0) / 1024).toFixed(0)} GB</div>
                  <UsageBar value={probe.gpu.utilPct || 0} color="from-emerald-500 to-teal-500" />
                  <GpuProvenance gpu={probe.gpu} />
                </>
              ) : (
                <>
                  <div className="mt-2 text-2xl font-bold text-white">—</div>
                  <div className="mt-1 text-[11px] text-slate-400">Not visible to this process</div>
                  <UsageBar value={0} color="from-emerald-500 to-teal-500" />
                  <GpuInvisibleReason reason={probe.gpuInvisible?.reason} />
                </>
              )}
            </div>
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-amber-500/15 to-orange-500/10 p-3">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-slate-400"><Clock className="h-3.5 w-3.5 text-amber-300" /> Ticks</div>
              <div className="mt-2 text-2xl font-bold text-white">{data?.tickCount ?? 0}</div>
              <div className="mt-1 text-[11px] text-slate-400">last tick {relativeTime(data?.lastTickAt)}</div>
              <div className="mt-1 text-[11px] text-slate-400">uptime {uptimeLabel(probe.uptimeMin)}</div>
            </div>
          </div>

          {probe.foreground && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-300">
              <Gamepad2 className="h-3.5 w-3.5 text-slate-400" /> Foreground app: <span className="font-mono text-slate-200">{probe.foreground}</span>
              {mode === 'gaming' && <span className="ml-auto text-rose-300">Low-power mode active — heavy work paused</span>}
            </div>
          )}
        </div>
      </div>

      {/* FIXED 2026-10-04: this banner used to render at the very BOTTOM of the panel,
          below the task board, the outreach block and the probe cards. On a normal
          viewport a failed "Run now" therefore produced a red message the operator
          never saw - which is exactly how "I clicked Run now and nothing happened"
          gets reported while the request in fact failed. It now sits directly above
          the job list the button belongs to. */}
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2">
          <span className="font-semibold uppercase tracking-wider">Last action failed</span>
          <span className="min-w-0 flex-1 break-words">{error}</span>
        </div>
      )}

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          {data?.businessDelivery?.targets?.length > 0 && (
            <section className="mb-4 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
              <h3 className="font-semibold text-slate-100">CEO sales targets</h3>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                {data.businessDelivery.targets.map((target) => (
                  <div key={target.id} className="rounded-lg border border-slate-800 p-3 text-sm">
                    <div className="font-medium text-slate-100">{target.label}</div>
                    <div className="mt-1 text-slate-300">{target.target} per {target.cadence}</div>
                    <p className="mt-2 text-xs text-slate-400">{target.current == null ? target.reason : target.current + ' confirmed'}</p>
                    <p className="mt-2 text-[10px] uppercase tracking-wider text-slate-500">{target.current == null ? 'Not measured' : 'Verified source'}{target.asOf ? ' · ' + relativeTime(target.asOf) : ''}</p>
                  </div>
                ))}
              </div>
              {data.businessDelivery.sales && <div className="mt-4 space-y-2 border-t border-slate-800 pt-3">
                <p className="text-xs text-slate-400">{data.businessDelivery.sales.notice}</p>
                {Object.entries(data.businessDelivery.sales.sources).map(([source, result]) => <div key={source} className="rounded border border-slate-800 p-2 text-xs">
                  <strong className="text-slate-200">{{shopify:'Shopify orders','pc-builder':'PC orders and completed builds',optimizer:'Optimizer purchases',crimsoncore:'CrimsonCore subscriptions'}[source] || source}</strong>
                  <span className="ml-2 text-slate-400">{result.status === 'verified' ? 'Connected' : result.status === 'permission-required' ? 'Permission needed' : result.status === 'partial' ? 'Partial coverage' : result.status === 'not-connected' ? 'Not connected' : 'Unavailable'}</span>
                  {result.paidPcUnitsThisWeek != null && <p className="mt-1 text-slate-300">{result.paidPcUnitsThisWeek} PC unit(s) in {result.paidPcOrdersThisWeek} confirmed paid Shopify order(s) this week.</p>}
                  <p className="mt-1 text-slate-400">{result.reason}</p>
                </div>)}
              </div>}
            </section>
          )}
          {data?.businessDelivery&&<div className="mb-4 space-y-3 rounded-xl border border-lime-500/30 bg-slate-950/50 p-4"><h3 className="font-semibold text-lime-200">Business outputs and blockers</h3><p className="text-sm text-slate-300">{data.businessDelivery.recordedPublications7Days} recorded social publications in the last 7 days · {data.businessDelivery.prepared} job result(s) prepared for a later step.</p><p className="text-xs text-slate-400">{data.businessDelivery.notice}</p>{data.businessDelivery.blockers.map(b=><div key={b.id} className="rounded border border-amber-500/30 p-2 text-xs"><strong className="text-amber-200">{b.name||b.id}: {b.state}</strong><span className="ml-2 text-slate-400">last result {relativeTime(b.lastRunAt)}</span><p className="mt-1 text-slate-300">{b.summary}</p></div>)}</div>}
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-cyan-300" />
          <PanelLabel info="Jobs run inside the server process — they keep going even when the dashboard is closed. Expand a job for its full run history and latest result.">Task board</PanelLabel>
          <span className="ml-auto text-[10px] uppercase tracking-wider text-slate-500">{jobList.filter((j) => j.status === 'running').length} running</span>
        </div>
        <div className="mt-4 space-y-3">
          {jobList.length === 0 && <div className="text-sm text-slate-400">No job records yet — the next tick creates them.</div>}
          {jobList.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              expanded={expandedId === job.id}
              onToggle={() => setExpandedId(expandedId === job.id ? null : job.id)}
              onRunJob={triggerSingleJob}
              runningJobId={runningJobId}
            />
          ))}
        </div>
      </section>

      {(data?.outreach?.ready > 0 || data?.outreach?.sent > 0) && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-emerald-300" />
            <PanelLabel info="Automated outreach for buyer-intent leads. Messages are personalised per lead with a photo-real advert principle and ONE complete price then auto-sent where a channel is configured (WhatsApp/Messenger).">Outreach auto-send</PanelLabel>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-white/10 bg-gradient-to-br from-emerald-500/15 to-teal-500/10 p-3 text-center">
              <div className="text-2xl font-bold text-white">{data?.outreach?.ready ?? 0}</div>
              <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">Ready to send</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-gradient-to-br from-sky-500/15 to-indigo-500/10 p-3 text-center">
              <div className="text-2xl font-bold text-white">{data?.outreach?.sent ?? 0}</div>
              <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">Sent</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-gradient-to-br from-amber-500/15 to-orange-500/10 p-3 text-center">
              <div className="text-2xl font-bold text-white">{data?.outreach?.lastSendAt ? relativeTime(data?.outreach?.lastSendAt) : '—'}</div>
              <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">Last send</div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}