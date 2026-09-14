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
  if (status === 'done') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-300/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 uppercase tracking-wide"><CheckCircle2 className="w-3 h-3" /> done</span>;
  if (status === 'error' || status === 'needs_action') return <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 border border-rose-300/60 px-2 py-0.5 text-[10px] font-semibold text-rose-800 uppercase tracking-wide"><XCircle className="w-3 h-3" /> {status === 'error' ? 'error' : 'needs you'}</span>;
  if (status === 'running' || status === 'busy') return <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 border border-blue-300/60 px-2 py-0.5 text-[10px] font-semibold text-blue-800 uppercase tracking-wide"><Clock className="w-3 h-3" /> running</span>;
  return <span className="inline-flex items-center rounded-full bg-slate-200 border border-slate-300/60 px-2 py-0.5 text-[10px] font-semibold text-slate-700 uppercase tracking-wide">{status || 'idle'}</span>;
}

export default function LogsPanel() {
  const [portal, setPortal] = useState(null);
  const [workforce, setWorkforce] = useState(null);
  const [status, setStatus] = useState('idle');

  const load = useCallback(async () => {
    setStatus((s) => (s === 'done' ? s : 'running'));
    try {
      const [p, w] = await Promise.all([
        (await fetch('/api/owner-portal')).json(),
        (await fetch('/api/workforce')).json(),
      ]);
      setPortal(p);
      setWorkforce(w);
      setStatus('done');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const jobs = portal?.workforce?.jobs || {};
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
            <h1 className="text-xl font-bold text-[#111827]">Execution Logs</h1>
            <p className="text-sm text-[#6B7280]">Audit trail of every tick, job and action the Genie ran.</p>
          </div>
        </div>
        <button onClick={load} className="flex items-center gap-1.5 rounded-full bg-[#E5E7EB] border border-[#D1D5DB] px-4 py-2 text-sm font-medium text-[#111827] shadow-[4px_4px_12px_rgba(0,0,0,0.06)] hover:bg-[#EDEEF2] transition-colors">
          {status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#E5E7EB] border border-[#D1D5DB] p-5 shadow-[6px_6px_16px_rgba(0,0,0,0.08)]">
          <div className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">Machine mode</div>
          <div className="mt-1.5 text-2xl font-bold text-[#C026D3] capitalize">{mode}</div>
          <div className="text-[11px] text-[#6B7280] mt-1 truncate">{workforce?.modeReason || portal?.workforce?.modeReason || ''}</div>
        </div>
        <div className="rounded-2xl bg-[#E5E7EB] border border-[#D1D5DB] p-5 shadow-[6px_6px_16px_rgba(0,0,0,0.08)]">
          <div className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">Autopilot ticks</div>
          <div className="mt-1.5 text-2xl font-bold text-[#3B82F6]">{tickCount}</div>
          <div className="text-[11px] text-[#6B7280] mt-1">{workforce?.busy ? 'Busy right now' : 'Idle between runs'}</div>
        </div>
        <div className="rounded-2xl bg-[#E5E7EB] border border-[#D1D5DB] p-5 shadow-[6px_6px_16px_rgba(0,0,0,0.08)]">
          <div className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">Last tick</div>
          <div className="mt-1.5 text-2xl font-bold text-[#F97316]">{lastTickAt ? new Date(lastTickAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'}</div>
          <div className="text-[11px] text-[#6B7280] mt-1">{fmtTime(lastTickAt)}</div>
        </div>
        <div className="rounded-2xl bg-[#E5E7EB] border border-[#D1D5DB] p-5 shadow-[6px_6px_16px_rgba(0,0,0,0.08)]">
          <div className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">Outreach sent</div>
          <div className="mt-1.5 text-2xl font-bold text-[#12B07E]">{workforce?.outreach?.sent ?? portal?.outreach?.sent ?? 0}</div>
          <div className="text-[11px] text-[#6B7280] mt-1">{workforce?.outreach?.ready ?? portal?.outreach?.ready ?? 0} ready to send</div>
        </div>
      </div>

      <div className="rounded-2xl bg-[#E5E7EB] border border-[#D1D5DB] shadow-[6px_6px_16px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#D1D5DB]">
          <Server className="w-4 h-4 text-[#C026D3]" />
          <h2 className="text-sm font-bold text-[#111827]">Workflow runs (most recent first)</h2>
        </div>
        {history.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-[#6B7280]">No workflow runs recorded yet — the autopilot will log every execution here.</div>
        ) : (
          <div className="max-h-[430px] overflow-y-auto divide-y divide-[#D1D5DB]/60">
            {history.map((h, i) => (
              <div key={i} className="flex items-start gap-3 px-5 py-2.5">
                <div className="w-24 shrink-0 pt-0.5 text-[11px] text-[#6B7280]">{fmtTime(h.at)}</div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[#111827]">{h.jobName}</div>
                  {h.note && <div className="text-xs text-[#6B7280] line-clamp-2 mt-0.5">{String(h.note).slice(0, 220)}</div>}
                </div>
                <div className="shrink-0 pt-1">{statusBadge(h.status)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#E5E7EB] border border-[#D1D5DB] shadow-[6px_6px_16px_rgba(0,0,0,0.08)]">
          <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#D1D5DB]">
            <TrendingUp className="w-4 h-4 text-[#3B82F6]" />
            <h2 className="text-sm font-bold text-[#111827]">Completed tasks</h2>
          </div>
          {completed.length === 0 ? (
            <div className="px-5 py-6 text-center text-sm text-[#6B7280]">No completed tasks logged yet.</div>
          ) : (
            <ul className="divide-y divide-[#D1D5DB]/60">
              {completed.map((t, i) => (
                <li key={i} className="px-5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-sm text-[#111827] line-clamp-2">{t.title || t.task || t.name || String(t)}</span>
                  <span className="shrink-0 text-[11px] text-[#6B7280] pt-0.5">{fmtTime(t.completedAt || t.doneAt || t.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl bg-[#E5E7EB] border border-[#D1D5DB] shadow-[6px_6px_16px_rgba(0,0,0,0.08)]">
          <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#D1D5DB]">
            <Database className="w-4 h-4 text-[#F97316]" />
            <h2 className="text-sm font-bold text-[#111827]">Counter events</h2>
          </div>
          {countersLog.length === 0 ? (
            <div className="px-5 py-6 text-center text-sm text-[#6B7280]">No counter events logged yet.</div>
          ) : (
            <ul className="divide-y divide-[#D1D5DB]/60">
              {countersLog.slice(0, 15).map((c, i) => (
                <li key={i} className="px-5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-sm text-[#111827]">
                    {c.label}
                    {c.delta != null && <span className="ml-1.5 text-[11px] font-semibold text-[#C026D3]">+{c.delta}</span>}
                    {c.note && <span className="block text-xs text-[#6B7280] truncate mt-0.5">{String(c.note).slice(0, 120)}</span>}
                  </span>
                  <span className="shrink-0 text-[11px] text-[#6B7280] pt-0.5">{fmtTime(c.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-[#E5E7EB] border border-[#D1D5DB] shadow-[6px_6px_16px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#D1D5DB]">
          <Send className="w-4 h-4 text-[#12B07E]" />
          <h2 className="text-sm font-bold text-[#111827]">Outreach</h2>
        </div>
        {outreach.length === 0 ? (
          <div className="px-5 py-6 text-center text-sm text-[#6B7280]">No outreach activity yet.</div>
        ) : (
          <div className="max-h-[320px] overflow-y-auto divide-y divide-[#D1D5DB]/60">
            {outreach.map((o, i) => (
              <div key={i} className="flex items-start gap-3 px-5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[#111827] truncate">{o.to || 'Lead'}</div>
                  <div className="text-xs text-[#6B7280] truncate mt-0.5">{o.platform || ''}{o.emailSubject ? ` · ${o.emailSubject}` : ''}</div>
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