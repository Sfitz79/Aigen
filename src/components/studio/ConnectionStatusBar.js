'use client';

import { useEffect, useRef, useState } from 'react';
import { useStudio } from './StudioContext.js';
import { Cpu, Bot, Share2, RefreshCw } from 'lucide-react';

const SOCIAL_PLATFORMS = [
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'messenger', label: 'Messenger' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'x', label: 'X' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'linkedin', label: 'LinkedIn' },
  // Reddit dropped from the status bar (retired 2026-10-27, monitored manually).
];

function dotColor(state) {
  if (state === 'green') return { dot: 'bg-emerald-500', ring: 'bg-emerald-500/20', text: 'text-emerald-400', label: 'Connected' };
  if (state === 'orange') return { dot: 'bg-amber-500', ring: 'bg-amber-500/20', text: 'text-amber-400', label: 'Warning' };
  if (state === 'red') return { dot: 'bg-rose-500', ring: 'bg-rose-500/20', text: 'text-rose-400', label: 'Offline' };
  return { dot: 'bg-slate-400', ring: 'bg-slate-400/20', text: 'text-slate-400', label: 'Checking' };
}

export default function ConnectionStatusBar() {
  const { health, socialStatus, checkHealth, checkSocialStatus } = useStudio();

  // live "last checked" clock so the dots feel alive
  const [now, setNow] = useState(Date.now());
  const mounted = useRef(true);
  useEffect(() => {
    const t = setInterval(() => { if (mounted.current) setNow(Date.now()); }, 1000);
    return () => { mounted.current = false; clearInterval(t); };
  }, []);

  const lastChecked = health?.ollama === null && socialStatus === null ? '…' : new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const serviceChip = (icon, name, state, detail, title) => {
    const c = dotColor(state);
    return (
      <div className="flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--pctg-border)] bg-[var(--pctg-surface)] px-2 py-1 shadow-[4px_4px_12px_rgba(0,0,0,0.25)]" title={title || (name + ': ' + c.label + (detail ? ' — ' + detail : ''))}>
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          <span className={`absolute inline-flex h-full w-full rounded-full ${c.dot} opacity-60 ${state === 'green' || state === 'orange' ? 'animate-ping' : ''}`} />
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${c.dot} ring-2 ${c.ring}`} />
        </span>
        {icon}
        <span className="text-xs font-medium text-[var(--pctg-text)]">{name}</span>
        <span className={`text-[10px] font-semibold uppercase tracking-wide ${c.text}`}>{c.label}</span>
      </div>
    );
  };

  const ollamaState = health?.ollama === true ? 'green' : health?.ollama === false ? 'red' : 'orange';
  const comfyState = health?.comfy === true ? 'green' : health?.comfy === false ? 'red' : 'orange';

  const configured = SOCIAL_PLATFORMS.filter((p) => !!socialStatus?.[p.id]?.configured).length;
  const socialState = socialStatus === null ? 'orange' : configured === 0 ? 'red' : configured === SOCIAL_PLATFORMS.length ? 'green' : 'orange';

  // Unlinked networks remain named in the Social chip and tooltip.
  const notLinked = SOCIAL_PLATFORMS.filter((p) => socialStatus !== null && !socialStatus?.[p.id]?.configured);
  const notLinkedShown = notLinked.slice(0, 2).map((p) => p.label).join(', ');
  const notLinkedMore = notLinked.length > 2 ? ` +${notLinked.length - 2}` : '';
  const socialTitle =
    `Social media — ${configured}/${SOCIAL_PLATFORMS.length} networks linked (${dotColor(socialState).label})\n` +
    SOCIAL_PLATFORMS.map((p) => `${p.label}: ${socialStatus === null ? 'Checking' : socialStatus?.[p.id]?.configured ? 'Connected' : 'Not linked'}`).join('\n');

  return (
    <div className="flex flex-nowrap items-center gap-2 overflow-hidden whitespace-nowrap rounded-2xl border border-[var(--pctg-border)] bg-[var(--pctg-bg)] px-3 py-1.5">
      <div className="flex items-center gap-2 shrink-0">
        {serviceChip(<Bot className="w-3.5 h-3.5 text-[var(--pctg-text-muted)]" />, 'Ollama', ollamaState, health?.ollama === false ? 'start ollama serve' : '', 'Ollama: ' + dotColor(ollamaState).label + (health?.ollama === false ? ' — start ollama serve' : ''))}
        {serviceChip(<Cpu className="w-3.5 h-3.5 text-[var(--pctg-text-muted)]" />, 'ComfyUI', comfyState, health?.comfy === false ? 'check ComfyUI window' : '', 'ComfyUI: ' + dotColor(comfyState).label + (health?.comfy === false ? ' — check ComfyUI window' : ''))}
      </div>

      <div className="h-6 w-px shrink-0 bg-[var(--pctg-border)]" />

      <div className="flex items-center gap-1.5 shrink-0 rounded-2xl border border-[var(--pctg-border)] bg-[var(--pctg-surface)] px-2.5 py-1 shadow-[4px_4px_12px_rgba(0,0,0,0.25)]" title={socialTitle}>
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          <span className={`absolute inline-flex h-full w-full rounded-full ${dotColor(socialState).dot} opacity-60 ${socialState === 'green' || socialState === 'orange' ? 'animate-ping' : ''}`} />
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${dotColor(socialState).dot} ring-2 ${dotColor(socialState).ring}`} />
        </span>
        <Share2 className="w-3.5 h-3.5 shrink-0 text-[var(--pctg-text-muted)]" />
        <span className="text-xs font-medium text-[var(--pctg-text)]">Social</span>
        <span className={`text-[10px] font-semibold uppercase tracking-wide ${dotColor(socialState).text}`}>{configured}/{SOCIAL_PLATFORMS.length}</span>
        {notLinked.length > 0 && (
          <>
            <span className="text-[10px] text-[var(--pctg-text-muted)]">·</span>
            <span className="truncate text-[10px] font-medium text-rose-400">
              {notLinkedShown}{notLinkedMore} not linked
            </span>
          </>
        )}
      </div>

      <div className="h-6 w-px shrink-0 bg-[var(--pctg-border)]" />

      <div className="flex items-center gap-1.5 text-[10px] text-[var(--pctg-text-muted)] shrink-0">
        <span className="relative flex h-1.5 w-1.5 mr-0.5">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 animate-ping" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
        </span>
        <span className="font-semibold text-emerald-400">Live</span>
        <span>·</span>
        <span>checked {lastChecked}</span>
      </div>
      <button
        onClick={() => { checkHealth(); checkSocialStatus(); }}
        className="flex items-center gap-1 rounded-full border border-[var(--pctg-border)] bg-[var(--pctg-surface)] px-2 py-1 text-[10px] text-[var(--pctg-text-muted)] hover:text-[var(--pctg-primary)] hover:border-[var(--pctg-primary)]/40 transition-colors shrink-0"
        title="Refresh status"
      >
        <RefreshCw className="w-3 h-3" /> Refresh
      </button>
    </div>
  );
}
