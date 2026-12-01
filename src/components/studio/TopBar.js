'use client';

import { useEffect, useRef, useState } from 'react';
import { useStudio } from './StudioContext.js';
import ConnectionStatusBar from './ConnectionStatusBar.js';
import { Bell, Settings, Sparkles, Crown, Zap, Clock } from 'lucide-react';

function modeStyle(mode) {
  if (mode === 'busy') return { color: 'text-blue-400', bg: 'bg-blue-500/15 border-blue-500/40', dot: 'bg-blue-500' };
  if (mode === 'gaming') return { color: 'text-fuchsia-400', bg: 'bg-fuchsia-500/15 border-fuchsia-500/40', dot: 'bg-[#C026D3]' };
  if (mode === 'active') return { color: 'text-emerald-400', bg: 'bg-emerald-500/15 border-emerald-500/40', dot: 'bg-emerald-500' };
  return { color: 'text-slate-300', bg: 'bg-slate-600/30 border-slate-500/40', dot: 'bg-slate-400' };
}

export default function TopBar() {
  const { activeTabMeta, setActiveTab, setSettingsOpen, manualCount, openOwnerPortal } = useStudio();
  const [workforce, setWorkforce] = useState(null);
  const mounted = useRef(true);
  const [now, setNow] = useState(0);
  const [ready, setReady] = useState(false);

  const load = async () => {
    try {
      const w = await (await fetch('/api/workforce')).json().catch(() => ({}));
      if (!mounted.current) return;
      setWorkforce(w);
    } catch {}
  };

  useEffect(() => {
    mounted.current = true;
    setReady(true);
    load();
    const t = setInterval(load, 30000);
    const clock = setInterval(() => { if (mounted.current) setNow(Date.now()); }, 1000);
    return () => { mounted.current = false; clearInterval(t); clearInterval(clock); };
  }, []);

  const mode = workforce?.mode || 'idle';
  const tickCount = workforce?.tickCount ?? 0;
  const ms = modeStyle(mode);
  const title = activeTabMeta?.name || 'Command Center';
  const desc = activeTabMeta?.desc || 'Your AI CEO running the business.';

  return (
    <header className="shrink-0 border-b border-[var(--pctg-border)] bg-[var(--pctg-surface)]">
      {/* Row 1 — status strip */}
      <div className="flex items-center gap-3 px-5 py-2">
        <div className="hidden lg:flex min-w-0 flex-1 overflow-hidden">
          <ConnectionStatusBar />
        </div>
        <div className="flex items-center gap-2 shrink-0 ml-auto lg:ml-0">
          <div className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 ${ms.bg}`} title={`Autopilot mode: ${mode} (${tickCount} ticks)`}>
            <span className={`h-1.5 w-1.5 rounded-full ${ms.dot}`} />
            <Zap className="w-3 h-3 text-[var(--pctg-text)]" />
            <span className={`text-[10px] font-bold uppercase tracking-wide ${ms.color}`}>{mode}</span>
            <span className="text-[10px] text-[var(--pctg-text-muted)]">· {tickCount} ticks</span>
          </div>
          <button
            type="button"
            onClick={() => openOwnerPortal('manual-actions')}
            className="relative flex items-center gap-1 rounded-full border border-[var(--pctg-border)] bg-[var(--pctg-surface)] px-2.5 py-1.5 hover:bg-[var(--pctg-nav-hover)] transition-colors"
            title={manualCount > 0 ? `${manualCount} manual action${manualCount === 1 ? '' : 's'} need${manualCount === 1 ? 's' : ''} you — jump to Owner Portal` : 'Open Owner Portal'}
          >
            <Bell className="w-3.5 h-3.5 text-[var(--pctg-text)]" />
            {manualCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F97316] px-1 text-[10px] font-bold text-white">
                {manualCount > 99 ? '99+' : manualCount}
              </span>
            )}
          </button>
          <div className="flex items-center gap-1 rounded-full border border-[var(--pctg-border)] bg-[var(--pctg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--pctg-text)]">
            <Clock className="w-3.5 h-3.5 text-[var(--pctg-text-muted)]" />
            <span suppressHydrationWarning>{ready ? new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '\u00a0'}</span>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1 rounded-full border border-[var(--pctg-border)] bg-[var(--pctg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--pctg-text)] hover:bg-[var(--pctg-nav-hover)] transition-colors"
          >
            <Settings className="w-3.5 h-3.5" /> Settings
          </button>
        </div>
      </div>

      {/* Row 2 — command strip */}
      <div className="flex items-center gap-4 px-5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-lg font-bold text-[var(--pctg-text)]">{title}</h1>
            {manualCount > 0 && (
              <span className="shrink-0 rounded-full bg-[#F97316]/15 border border-[#F97316]/40 px-2 py-0.5 text-[10px] font-bold text-amber-300 uppercase tracking-wide">
                {manualCount} need{manualCount === 1 ? 's' : ''} you
              </span>
            )}
          </div>
          <p className="truncate text-xs text-[var(--pctg-text-muted)]">{desc}</p>
        </div>
        <div className="hidden md:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('genie')}
            className="flex items-center gap-1.5 rounded-full bg-[#C026D3] px-3 py-1.5 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(192,38,211,0.35)] hover:bg-[#9D1FB0] transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" /> New task
          </button>
          <button
            type="button"
            onClick={() => openOwnerPortal('manual-actions')}
            className="flex items-center gap-1.5 rounded-full border border-[var(--pctg-border)] bg-[var(--pctg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--pctg-text)] hover:bg-[var(--pctg-nav-hover)] transition-colors"
          >
            <Crown className="w-3.5 h-3.5 text-[#C026D3]" /> Owner Portal
            {manualCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F97316] px-1 text-[10px] font-bold text-white">
                {manualCount > 99 ? '99+' : manualCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
