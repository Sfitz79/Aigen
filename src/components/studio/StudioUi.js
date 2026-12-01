'use client';

import { useState, useCallback, useEffect } from 'react';
import { Loader2, Check, Copy, Download, ExternalLink, X, Volume2, RefreshCw, StopCircle } from 'lucide-react';
import { STATUS_STYLES, STATUS_LABELS } from './constants.js';
import SafeMedia from './SafeMedia.js';

export function PanelLabel({ children, info }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
      <span className="w-1 h-4 rounded-full bg-[var(--pctg-primary)]" />
      {children}
      {info && <InfoTip text={info} />}
    </span>
  );
}

export function InfoTip({ text, className = '' }) {
  return (
    <span className={`group relative inline-flex items-center justify-center ${className}`}>
      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-500/80 bg-slate-800 text-[9px] font-bold text-slate-300 transition-colors group-hover:border-[var(--pctg-primary)] group-hover:text-[var(--pctg-primary)]" title={text}>i</span>
      <span className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-56 -translate-x-1/2 rounded-lg border border-slate-700 bg-slate-950/95 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-200 opacity-0 shadow-lg transition-all duration-150 group-hover:opacity-100 group-hover:translate-y-0 translate-y-1">
        {text}
      </span>
    </span>
  );
}

export function StepBadge({ n }) {
  return (
    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--pctg-primary)]/15 border border-[var(--pctg-primary)]/30 text-[10px] font-bold text-[#8ecbff] shrink-0">{n}</span>
  );
}

export function BackendRow({ name, up, url }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`w-2 h-2 rounded-full ${up === true ? 'bg-emerald-400' : up === false ? 'bg-rose-500' : 'bg-slate-600'}`} />
      <span className="text-slate-300">{name}</span>
      <span className="ml-auto font-mono text-slate-500 truncate max-w-[9rem]">{url || '…'}</span>
    </div>
  );
}

export function EmptyState() {
  return <div className="border border-dashed border-[var(--pctg-border)] rounded-xl p-10 text-center text-[var(--pctg-muted)] text-sm">No results yet. Enter a prompt above and hit Generate.</div>;
}

export function SettingsField({ label, value, onChange, hint }) {
  return (
    <div>
      <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">{label}</label>
      <input value={value || ''} onChange={(e) => onChange(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
      {hint && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
    </div>
  );
}

export function StageChip({ stage, stages }) {
  const s = stages?.[stage] || { status: 'pending' };
  return (
    <div className={`flex-1 min-w-0 rounded-lg border border-slate-800 px-3 py-2 text-center ${s.status === 'running' ? 'bg-amber-500/10' : 'bg-slate-900/40'}`}>
      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${STATUS_STYLES[s.status] || STATUS_STYLES.pending}`}>{STATUS_LABELS[s.status] || s.status}</span>
      <div className="text-[11px] text-slate-400 mt-1 truncate" title={s.label}>{s.label}</div>
    </div>
  );
}

export function CopyBtn({ id, text, copiedId, onCopy, label }) {
  return (
    <button onClick={() => onCopy(id, text)} className="inline-flex items-center gap-1 text-xs text-[var(--pctg-primary)] hover:text-[#e0313f]">
      {copiedId === id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {label || (copiedId === id ? 'Copied' : 'Copy')}
    </button>
  );
}

export function PreviewModal({ item, onClose, copied, onCopy }) {
  if (!item) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-6" onClick={onClose}>
      <div className="relative max-w-4xl w-full max-h-full bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-4 mb-3">
          <span className="text-sm text-slate-200 font-mono truncate">{item.name}</span>
          <button onClick={onClose} className="text-slate-400 hover:text-white shrink-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="overflow-y-auto flex-1">
          {item.kind === 'image' && <SafeMedia type="image" src={item.url} alt={item.name} caption={item.caption || item.name} className="w-full max-h-[70vh] object-contain rounded-lg bg-slate-950" />}
          {item.kind === 'video' && <SafeMedia type="video" src={item.url} controls autoPlay playsInline className="w-full max-h-[70vh] rounded-lg bg-black" />}
          {item.kind === 'audio' && <SafeMedia type="audio" src={item.url} controls autoPlay className="w-full" />}
        </div>
        <div className="flex items-center gap-2 mt-4 flex-wrap">
          <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md text-xs font-medium text-white"><ExternalLink className="w-3.5 h-3.5" /> Open</a>
          <a href={item.url} download={item.name} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md text-xs font-medium text-slate-200"><Download className="w-3.5 h-3.5" /> Download</a>
          <button onClick={() => onCopy(item.url)} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md text-xs font-medium text-slate-200">{copied === item.url ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied === item.url ? 'Copied' : 'Copy link'}</button>
        </div>
      </div>
    </div>
  );
}

export function PreviousCreations({ kind, match = '', limit = 12, refreshKey = 0 }) {
  const [items, setItems] = useState(null);
  const [preview, setPreview] = useState(null);
  const [copied, setCopied] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/generated');
      const data = await res.json().catch(() => ({}));
      setItems(data.items || []);
    } catch {}
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  const filtered = (items || []).filter((i) => i.kind === kind && (!match || i.name.includes(match)));

  if (items === null) return null;
  if (!filtered.length) return null;

  const copyUrl = async (url) => {
    try { await navigator.clipboard.writeText(window.location.origin + url); setCopied(url); setTimeout(() => setCopied(null), 1500); } catch {}
  };

  const label = kind === 'image' ? 'images' : kind === 'video' ? 'videos' : 'audio';

  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Previous {label} ({filtered.length})</span>
        <button onClick={load} className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"><RefreshCw className="w-3 h-3" /> Refresh</button>
      </div>
      {kind === 'audio' ? (
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {filtered.slice(0, limit).map((i) => (
            <div key={i.name} className="flex items-center gap-3 bg-slate-950 rounded-lg p-2">
              <Volume2 className="w-4 h-4 text-slate-500 shrink-0" />
              <SafeMedia type="audio" src={i.url} controls preload="none" className="h-9 flex-1 min-w-0" />
              <span className="text-[11px] font-mono text-slate-400 truncate max-w-[180px]">{i.name}</span>
              <a href={i.url} download={i.name} className="text-slate-400 hover:text-white shrink-0"><Download className="w-3.5 h-3.5" /></a>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {filtered.slice(0, limit).map((i) => (
            <button key={i.name} onClick={() => setPreview(i)} className="group relative aspect-video rounded-lg overflow-hidden border border-slate-700 bg-slate-950 hover:border-[var(--pctg-primary)] transition-colors" title={i.name}>
              {i.kind === 'image' ? <SafeMedia type="image" src={i.url} alt={i.caption || i.name} caption={i.caption || i.name} loading="lazy" compact className="w-full h-full object-cover" /> : <SafeMedia type="video" src={i.url} muted preload="metadata" compact className="w-full h-full object-cover" />}
              <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[10px] text-white/90 px-1.5 py-0.5 truncate">{i.caption || i.name}</span>
            </button>
          ))}
        </div>
      )}
      <PreviewModal item={preview} onClose={() => setPreview(null)} copied={copied} onCopy={copyUrl} />
    </div>
  );
}

export function RunCard({ run, assetUrl, copiedId, onCopy, onCancel }) {
  const showSpinner = run.status === 'queued' || run.status === 'running' || run.status === 'finalizing';
  const pct = run.progress || 0;
  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-xl overflow-hidden">
      <div className="flex items-start gap-3 px-5 py-3 border-b border-slate-800">
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${STATUS_STYLES[run.status]}`}>{STATUS_LABELS[run.status]}</span>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-slate-300 truncate">{run.prompt}</p>
          <p className="text-[11px] text-slate-500 font-mono mt-0.5">
            {new Date(run.createdAt).toLocaleTimeString()}
            {run.status === 'running' && run.node !== null && ` · node ${run.node}`}
          </p>
        </div>
        {showSpinner && onCancel && (
          <button onClick={() => onCancel(run)} title="Force stop this generation" className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 hover:bg-rose-500/25 hover:text-rose-300 transition-colors shrink-0 text-xs font-medium">
            <StopCircle className="w-4 h-4" /> Stop
          </button>
        )}
      </div>
      <div className="px-5 py-4">
        {showSpinner && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm text-slate-400">
              <div className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" />
                <span>{run.status === 'queued' ? 'Queued…' : run.status === 'finalizing' ? 'Finalizing output…' : run.progress ? `Sampling…` : 'Starting…'}</span>
              </div>
              <span className="text-xs font-mono text-[var(--pctg-primary)] font-semibold">{pct}%</span>
            </div>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full rounded-full transition-all duration-500 ease-out" style={{ width: `${pct}%`, background: 'linear-gradient(90deg, var(--pctg-primary), #e0313f)' }} />
            </div>
          </div>
        )}
        {run.error && <div className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 whitespace-pre-wrap break-all">{run.error}</div>}
        {run.files?.length > 0 && (
          <div className="space-y-3">
            {run.files.map((f, i) => (
              <div key={i} className="space-y-2">
                {f.kind === 'image' && <SafeMedia type="image" src={assetUrl(f)} alt={run.prompt} caption={run.prompt} className="max-h-96 mx-auto rounded-lg border border-slate-800 bg-black" loading="lazy" />}
                {f.kind === 'video' && (
                  <div className="relative rounded-xl overflow-hidden border border-slate-700 bg-black group">
                    <SafeMedia type="video" src={f.url || assetUrl(f)} controls loop playsInline className="w-full max-h-[28rem] mx-auto" />
                    <div className="absolute inset-0 pointer-events-none rounded-xl ring-1 ring-inset ring-white/10" />
                  </div>
                )}
                {f.kind === 'audio' && <SafeMedia type="audio" src={f.url || assetUrl(f)} controls className="w-full" />}
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-mono truncate">{f.filename || f.name}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button onClick={() => onCopy('file-' + i, f.url || assetUrl(f))} className="text-[var(--pctg-primary)] hover:text-[#e0313f]">
                      {copiedId === 'file-' + i ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                    <a href={f.url || assetUrl(f)} download={f.filename || f.name} className="text-[var(--pctg-primary)] hover:text-[#e0313f]"><Download className="w-3.5 h-3.5" /></a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

