'use client';

import { useEffect, useState, useCallback } from 'react';
import { Loader2, RefreshCw, ScrollText, Server, CheckCircle2, XCircle, Clock, TrendingUp, Send, Database } from 'lucide-react';

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function statusBadge(status) {
  if (status === 'done') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 uppercase tracking-wide"><CheckCircle2 className="w-3 h-3" /> done</span>;
  if (status === 'error' || status === 'needs_action') return <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 border border-rose-500/30 px-2 py-0.5 text-[10px] font-semibold text-rose-300 uppercase tracking-wide"><XCircle className="w-3 h-3" /> {status === 'error' ? 'error' : 'needs you'}</span>;
  if (status === 'running' || status === 'busy') return <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 border border-blue-500/30 px-2 py-0.5 text-[10px] font-semibold text-blue-300 uppercase tracking-wide"><Clock className="w-3 h-3" /> running</span>;
  return <span className="inline-flex items-center rounded-full bg-slate-600/30 border border-slate-500/40 px-2 py-0.5 text-[10px] font-semibold text-slate-300 uppercase tracking-wide">{status || 'idle'}</span>;
}

export default function LogsPanel() {
  const [portal, setPortal] = useState(null);
  const [workforce, setWorkforce] = useState(null);
  const [status, setStatus] = useState('idle');

  const load = useCallback(async () => {
    setStatus((s) => (s === 'done' ? s : 'running'));
    // A 500 (or an HTML error page) must not poison state: previously
    // `.json()` was called with no res.ok check, so one failed poll left
    // `workforce.jobs` non-object and the next render threw
    // "Cannot convert undefined or null to object" in Object.values.
    const getJson = async (url) => {
      const res = await fetch(url);
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        return null;
      }
      return res.ok && json ? json : null;
    };
    try {
      const [p, w] = await Promise.all([getJson('/api/owner-portal'), getJson('/api/workforce')]);
      // Only overwrite with real payloads; keep the last good render otherwise.
      if (p) setPortal(p);
      if (w) setWorkforce(w);
      setStatus(p || w ? 'done' : 'error');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  // Guard the shape, not just null: a failed poll can leave these as
  // non-objects, and Object.values() on those throws inside the render.
  const jobs = (portal?.workforce?.jobs && typeof portal.workforce.jobs === 'object') ? portal.workforce.jobs : {};
  const jobList = Object.values(jobs);
  const history = jobList.flatMap((j) =>
    (j.history || []).map((h) => ({ ...h, jobName: j.name || j.id }))
  ).sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0)).slice(0, 40);
  const completed = (portal?.genie?.completedTasks || []).slice(0, 12);
  const countersLog = portal?.countersLog || [];
  const outreach = (portal?.outreach?.recent || []).slice(0, 10);
  const mode = workforce?.mode || portal?.workforce?.mode || 'idle';
  const tickCount = workforce?.tickCount ?? portal?.workforce?.tickCount ?? 0;
  const lastTickAt = workforce?.lastTickAt || portal?.workforce?.lastTickAt || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#C026D3] text-white shadow-[0_4px_12px_rgba(192,38,211,0.35)]">
            <ScrollText className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#E2E8F0]">Execution Logs</h1>
            <p className="text-sm text-[#94A3B8]">Audit trail of every tick, job and action the Genie ran.</p>
          </div>
        </div>
        <button onClick={load} className="flex items-center gap-1.5 rounded-full bg-[#141A24] border border-[#283243] px-4 py-2 text-sm font-medium text-[#E2E8F0] shadow-[4px_4px_12px_rgba(0,0,0,0.4)] hover:bg-[#1B2430] transition-colors">
          {status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#141A24] border border-[#283243] p-5 shadow-[6px_6px_16px_rgba(0,0,0,0.35)]">
          <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">Machine mode</div>
          <div className="mt-1.5 text-2xl font-bold text-[#C026D3] capitalize">{mode}</div>
          <div className="text-[11px] text-[#94A3B8] mt-1 truncate">{workforce?.modeReason || portal?.workforce?.modeReason || ''}</div>
        </div>
        <div className="rounded-2xl bg-[#141A24] border border-[#283243] p-5 shadow-[6px_6px_16px_rgba(0,0,0,0.35)]">
          <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">Autopilot ticks</div>
          <div className="mt-1.5 text-2xl font-bold text-[#3B82F6]">{tickCount}</div>
          <div className="text-[11px] text-[#94A3B8] mt-1">{workforce?.busy ? 'Busy right now' : 'Idle between runs'}</div>
        </div>
        <div className="rounded-2xl bg-[#141A24] border border-[#283243] p-5 shadow-[6px_6px_16px_rgba(0,0,0,0.35)]">
          <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">Last tick</div>
          <div className="mt-1.5 text-2xl font-bold text-[#F97316]">{lastTickAt ? new Date(lastTickAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'}</div>
          <div className="text-[11px] text-[#94A3B8] mt-1">{fmtTime(lastTickAt)}</div>
        </div>
        <div className="rounded-2xl bg-[#141A24] border border-[#283243] p-5 shadow-[6px_6px_16px_rgba(0,0,0,0.35)]">
          <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">Outreach sent</div>
          <div className="mt-1.5 text-2xl font-bold text-[#12B07E]">{workforce?.outreach?.sent ?? portal?.outreach?.sent ?? 0}</div>
          <div className="text-[11px] text-[#94A3B8] mt-1">{workforce?.outreach?.ready ?? portal?.outreach?.ready ?? 0} ready to send</div>
        </div>
      </div>

      <div className="rounded-2xl bg-[#141A24] border border-[#283243] shadow-[6px_6px_16px_rgba(0,0,0,0.35)] overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#283243]">
          <Server className="w-4 h-4 text-[#C026D3]" />
          <h2 className="text-sm font-bold text-[#E2E8F0]">Workflow runs (most recent first)</h2>
        </div>
        {history.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-[#94A3B8]">No workflow runs recorded yet — the autopilot will log every execution here.</div>
        ) : (
          <div className="max-h-[430px] overflow-y-auto divide-y divide-[#283243]/60">
            {history.map((h, i) => (
              <div key={i} className="flex items-start gap-3 px-5 py-2.5">
                <div className="w-24 shrink-0 pt-0.5 text-[11px] text-[#94A3B8]">{fmtTime(h.at)}</div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[#E2E8F0]">{h.jobName}</div>
                  {h.note && <div className="text-xs text-[#94A3B8] line-clamp-2 mt-0.5">{String(h.note).slice(0, 220)}</div>}
                </div>
                <div className="shrink-0 pt-1">{statusBadge(h.status)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#141A24] border border-[#283243] shadow-[6px_6px_16px_rgba(0,0,0,0.35)]">
          <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#283243]">
            <TrendingUp className="w-4 h-4 text-[#3B82F6]" />
            <h2 className="text-sm font-bold text-[#E2E8F0]">Completed tasks</h2>
          </div>
          {completed.length === 0 ? (
            <div className="px-5 py-6 text-center text-sm text-[#94A3B8]">No completed tasks logged yet.</div>
          ) : (
            <ul className="divide-y divide-[#283243]/60">
              {completed.map((t, i) => (
                <li key={i} className="px-5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-sm text-[#E2E8F0] line-clamp-2">{t.title || t.task || t.name || String(t)}</span>
                  <span className="shrink-0 text-[11px] text-[#94A3B8] pt-0.5">{fmtTime(t.completedAt || t.doneAt || t.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl bg-[#141A24] border border-[#283243] shadow-[6px_6px_16px_rgba(0,0,0,0.35)]">
          <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#283243]">
            <Database className="w-4 h-4 text-[#F97316]" />
            <h2 className="text-sm font-bold text-[#E2E8F0]">Counter events</h2>
          </div>
          {countersLog.length === 0 ? (
            <div className="px-5 py-6 text-center text-sm text-[#94A3B8]">No counter events logged yet.</div>
          ) : (
            <ul className="divide-y divide-[#283243]/60">
              {countersLog.slice(0, 15).map((c, i) => (
                <li key={i} className="px-5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-sm text-[#E2E8F0]">
                    {c.label}
                    {c.delta != null && <span className="ml-1.5 text-[11px] font-semibold text-[#C026D3]">+{c.delta}</span>}
                    {c.note && <span className="block text-xs text-[#94A3B8] truncate mt-0.5">{String(c.note).slice(0, 120)}</span>}
                  </span>
                  <span className="shrink-0 text-[11px] text-[#94A3B8] pt-0.5">{fmtTime(c.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-[#141A24] border border-[#283243] shadow-[6px_6px_16px_rgba(0,0,0,0.35)] overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#283243]">
          <Send className="w-4 h-4 text-[#12B07E]" />
          <h2 className="text-sm font-bold text-[#E2E8F0]">Outreach</h2>
        </div>
        {outreach.length === 0 ? (
          <div className="px-5 py-6 text-center text-sm text-[#94A3B8]">No outreach activity yet.</div>
        ) : (
          <div className="max-h-[320px] overflow-y-auto divide-y divide-[#283243]/60">
            {outreach.map((o, i) => (
              <div key={i} className="flex items-start gap-3 px-5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[#E2E8F0] truncate">{o.to || 'Lead'}</div>
                  <div className="text-xs text-[#94A3B8] truncate mt-0.5">{o.platform || ''}{o.emailSubject ? ` · ${o.emailSubject}` : ''}</div>
                </div>
                <div className="shrink-0 pt-1">{statusBadge(o.status)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}