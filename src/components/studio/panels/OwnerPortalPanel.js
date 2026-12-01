'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, Archive, Bot, Boxes, Brain, Briefcase, Check, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Copy, Crown, Download,
  Eye, EyeOff, FlaskConical, Gauge, HeartPulse, ImagePlus, Lightbulb, ListChecks, Loader2, Megaphone, MessageSquare, MessageSquareReply, Mic,
  Moon, Pencil, Play, RefreshCw, Rocket, Send, ShieldAlert, Sparkles, StopCircle, Sunrise, Target, Trash2, TrendingUp,
  Upload, UserCheck, Users, VideoOff, Volume2, Wrench, X, XCircle, Zap, AlertTriangle, Building2, Gamepad2, MapPin, ExternalLink, Shell, ShellIcon, CalendarClock, Cpu,
} from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';
import Markdown from './Markdown.js';

const HEALTH_STYLES = {
  'all-up': { label: 'All apps up', shortLabel: 'Apps up', cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  partial: { label: 'Partial outage', shortLabel: 'Partial', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  down: { label: 'All down', shortLabel: 'Apps down', cls: 'border-rose-500/40 bg-rose-500/10 text-rose-300' },
  unknown: { label: 'Not checked yet', shortLabel: 'Apps', cls: 'border-slate-600/50 bg-slate-800/40 text-slate-400' },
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

function isVideoMediaUrl(url) {
  const value = String(url || '');
  let signedPath = '';
  try {
    signedPath = new URL(value, 'https://studio.invalid').searchParams.get('p') || '';
  } catch {}
  return /\/videos\//i.test(signedPath || value) || /\.(mp4|m4v|mov|webm)(?:[?#]|$)/i.test(signedPath || value);
}

function leadsByStatusText(byStatus) {
  // Default params only fire for `undefined`, NOT `null` - the API returns
  // null for absent sections, which made Object.entries(null) throw.
  const src = byStatus && typeof byStatus === 'object' ? byStatus : {};
  const entries = Object.entries(src)
    .filter(([, n]) => Number(n) > 0)
    .sort((a, b) => b[1] - a[1]);
  if (!entries.length) return 'none';
  return entries
    .slice(0, 2)
    .map(([k, n]) => `${n} ${String(k).replace(/[_-]/g, ' ')}`)
    .join(' · ');
}

function appHealthCounts(apps) {
  // Same null-vs-undefined trap: health.apps is null in production.
  const src = apps && typeof apps === 'object' ? apps : {};
  const list = Object.values(src).filter(Boolean);
  if (!list.length) return { ok: 0, total: 0 };
  return { ok: list.filter((a) => a?.ok).length, total: list.length };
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

function Card({ children, className = '', id }) {
  return <section id={id} className={`rounded-2xl border border-slate-800 bg-slate-900/60 p-4 ${className}`}>{children}</section>;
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

function CeoDirectPromptBox({ onRefresh }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [messages, setMessages] = useState([]);
  const [listening, setListening] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [speakingId, setSpeakingId] = useState(null);
  const scrollRef = useRef(null);
  const abortCtrlRef = useRef(null);
  const audioRef = useRef(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('aigen-owner-ceo-thread') || '[]');
      if (Array.isArray(saved) && saved.length > 0) {
        setMessages(saved);
      }
    } catch {}
  }, []);

  const saveHistory = (msgs) => {
    try {
      localStorage.setItem('aigen-owner-ceo-thread', JSON.stringify(msgs.slice(-15)));
    } catch {}
  };

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy]);

  const executivePresets = [
    { label: '📋 CEO Brief & Priorities', prompt: "Give me today's CEO brief — top priorities, performance health, and our next 3 moves." },
    { label: '🎯 Hot Leads & Pipeline', prompt: 'Review our hot leads and tell me who needs immediate follow-up today to close a sale.' },
    { label: '🔍 Audit the Genie & QC', prompt: 'Audit the Genie agent workload and review our active marketing campaigns for brand quality control.' },
    { label: '🌐 Web Research & R&D Scout', prompt: 'Search the web for current UK GPU pricing, competitor moves, and scout high-demand product/feature gaps.' },
    { label: '🧠 Self-Improvement & Intel', prompt: 'Run a self-improvement cycle: refresh model intelligence, update web research findings, and check app health.' },
    { label: '💰 Finance & Margin Strategy', prompt: 'Model our current build margins, cashflow outlook, and zero-cost funding/partnership opportunities.' },
  ];

  const stopGeneration = () => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
      abortCtrlRef.current = null;
    }
  };

  const speakClean = (text) => {
    return String(text || '')
      .replace(/[#*`>[\]|_\\/=]/g, ' ')
      .replace(/&/g, ' and ')
      .replace(/@/g, ' at ')
      .replace(/£/g, ' pounds ')
      .replace(/[\u{1F600}-\u{1F9FF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const speak = async (msgId, text) => {
    if (speakingId === msgId) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      setSpeakingId(null);
      return;
    }
    const clean = speakClean(text);
    if (!clean) return;
    try {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      setSpeakingId(msgId);
      const res = await fetch('/api/genie/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean.slice(0, 1500), provider: 'kokoro', voice: 'bm_daniel' }),
      });
      if (!res.ok) throw new Error('TTS failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        setSpeakingId(null);
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setSpeakingId(null);
        URL.revokeObjectURL(url);
      };
      audio.play();
    } catch {
      setSpeakingId(null);
    }
  };

  const copyResponse = (id, text) => {
    try {
      navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {}
  };

  const sendMessage = async (textToSend) => {
    const text = String(textToSend || input).trim();
    if (!text || busy) return;
    setInput('');
    const userMsg = { role: 'user', content: text, at: new Date().toISOString() };
    const nextMsgs = [...messages, userMsg];
    setMessages(nextMsgs);
    setBusy(true);
    setStatus('Connecting to AI Genie…');

    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;

    const assistantIdx = nextMsgs.length;
    setMessages((prev) => [...prev, { role: 'assistant', content: '', partial: true, at: new Date().toISOString() }]);

    try {
      const res = await fetch('/api/genie/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMsgs.map((m) => ({ role: m.role, content: m.content })),
          target: 'ceo',
          role: 'ceo',
        }),
        signal: ctrl.signal,
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err?.error || `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let acc = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          let obj;
          try { obj = JSON.parse(line); } catch { continue; }
          if (typeof obj.s === 'string') {
            setStatus(obj.s);
          } else if (typeof obj.t === 'string') {
            acc += obj.t;
            setStatus('');
            setMessages((prev) => prev.map((m, i) => (i === assistantIdx ? { ...m, content: acc } : m)));
          } else if (obj.done) {
            const finalMsg = {
              role: 'assistant',
              content: obj.result || acc,
              partial: false,
              usedTools: obj.usedTools || [],
              at: new Date().toISOString(),
            };
            setMessages((prev) => {
              const updated = prev.map((m, i) => (i === assistantIdx ? finalMsg : m));
              saveHistory(updated);
              return updated;
            });
            if (onRefresh) onRefresh();
            setStatus('');
            return;
          }
        }
      }

      const finalMsg = { role: 'assistant', content: acc, partial: false, at: new Date().toISOString() };
      setMessages((prev) => {
        const updated = prev.map((m, i) => (i === assistantIdx ? finalMsg : m));
        saveHistory(updated);
        return updated;
      });
      if (onRefresh) onRefresh();
    } catch (err) {
      if (err.name === 'AbortError') {
        setMessages((prev) => prev.map((m, i) => (i === assistantIdx ? { ...m, content: m.content || 'Direct prompt cancelled by user.', partial: false } : m)));
      } else {
        setMessages((prev) => prev.map((m, i) => (i === assistantIdx ? { ...m, content: `Error communicating with AI CEO: ${err.message}`, error: true, partial: false } : m)));
      }
    } finally {
      setBusy(false);
      setStatus('');
      abortCtrlRef.current = null;
    }
  };

  const startListening = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = 'en-GB';
    rec.onresult = (e) => {
      const t = e.results?.[0]?.[0]?.transcript || '';
      if (t) setInput((v) => (v ? `${v} ${t}` : t));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const clearThread = () => {
    setMessages([]);
    localStorage.removeItem('aigen-owner-ceo-thread');
  };

  return (
    <Card className="border-cyan-500/30 bg-gradient-to-br from-slate-900/95 via-slate-950 to-[#100c24] shadow-[0_15px_35px_rgba(8,12,30,0.5)]">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--pctg-primary)] to-cyan-500 text-white shadow-md shadow-cyan-500/20">
            <Crown className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white tracking-wide">Direct Input to AI Genie (CEO / COO)</span>
              <span className="rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-cyan-300">
                Executive Command
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Direct line to your AI Chief Executive. Give strategic commands, request decisions, triage workloads, or get real-time business audits.
            </p>
          </div>
        </div>
        {messages.length > 0 && (
          <div className="flex items-center gap-2">
            {busy && (
              <button
                type="button"
                onClick={stopGeneration}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                <StopCircle className="h-3.5 w-3.5" /> Stop
              </button>
            )}
            <button
              type="button"
              onClick={clearThread}
              title="Clear direct command history"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear thread
            </button>
          </div>
        )}
      </div>

      {/* Preset Action Pills */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {executivePresets.map((preset, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => sendMessage(preset.prompt)}
            disabled={busy}
            className="rounded-full border border-slate-700/80 bg-slate-800/50 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-cyan-500/50 hover:bg-cyan-500/10 hover:text-cyan-200 transition-colors disabled:opacity-50"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Thread display */}
      {messages.length > 0 && (
        <div ref={scrollRef} className="mt-4 max-h-96 space-y-3 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[var(--pctg-primary)] text-white rounded-br-sm'
                    : 'border border-slate-800 bg-slate-900/90 text-slate-200 rounded-bl-sm'
                }`}
              >
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {m.role === 'user' ? (
                    <span className="text-white/90">Simon (Owner / Boss)</span>
                  ) : (
                    <span className="flex items-center gap-1 text-cyan-300">
                      <Crown className="h-3 w-3" /> AI Genie (CEO / COO)
                    </span>
                  )}
                  {m.at && <span className="text-slate-500 ml-auto">{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
                </div>
                {m.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{m.content}</p>
                ) : (
                  <div className="space-y-2 text-slate-200">
                    <Markdown text={m.content} />
                    {Array.isArray(m.usedTools) && m.usedTools.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {m.usedTools.map((t, ti) => (
                          <span key={ti} className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-300">
                            ⚙ {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {!m.partial && m.content && (
                      <div className="mt-2 flex items-center gap-2 border-t border-slate-800/80 pt-1.5 text-slate-400">
                        <button
                          type="button"
                          onClick={() => copyResponse(`ceo-${idx}`, m.content)}
                          className="inline-flex items-center gap-1 text-[10px] hover:text-white"
                        >
                          {copiedId === `ceo-${idx}` ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />} Copy
                        </button>
                        <button
                          type="button"
                          onClick={() => speak(`ceo-${idx}`, m.content)}
                          className="inline-flex items-center gap-1 text-[10px] hover:text-cyan-300"
                        >
                          <Volume2 className={`h-3 w-3 ${speakingId === `ceo-${idx}` ? 'text-cyan-300 animate-pulse' : ''}`} />
                          {speakingId === `ceo-${idx}` ? 'Speaking…' : 'Read aloud'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3.5 py-2 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                <span>{status || 'AI Genie is analyzing business state and formulating executive response…'}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="mt-3 space-y-2"
      >
        <div className="relative">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            rows={2}
            placeholder="Type a direct command or strategic query to the AI Genie CEO/COO (e.g. 'Review lead follow-ups and tell me today\'s priority moves'). Press Enter to send..."
            className="w-full rounded-xl border border-slate-700/80 bg-slate-950/90 p-3 pr-24 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500/50 resize-none"
          />
          <div className="absolute right-2.5 bottom-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={startListening}
              title={listening ? 'Listening...' : 'Voice prompt'}
              className={`rounded-lg p-1.5 transition-colors ${
                listening ? 'bg-rose-500 text-white animate-pulse' : 'text-slate-400 hover:text-cyan-300 hover:bg-slate-800'
              }`}
            >
              <Mic className="h-4 w-4" />
            </button>
            <button
              type="submit"
              disabled={!input.trim() || busy}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--pctg-primary)] hover:bg-[var(--pctg-primary-dark)] px-3 py-1.5 text-xs font-semibold text-white shadow-md disabled:opacity-50 transition-all"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              <span>Direct</span>
            </button>
          </div>
        </div>
      </form>
    </Card>
  );
}

export default function OwnerPortalPanel() {
  const { ownerFocus, setOwnerFocus, copiedId, copyText } = useStudio();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  // Per-finding inline feedback. See the Go / Implement button for why the
  // panel-level `error` state is not sufficient feedback for this card.
  const [rdNotice, setRdNotice] = useState({});
  // Sticky toast so EVERY runAction call gives feedback where the eye already
  // is. Without this, 17 CTAs across this panel could fail silently.
  const [actionToast, setActionToast] = useState(null);
  const [flashManual, setFlashManual] = useState(false);
  const [form, setForm] = useState({ systemName: '', systemPrice: '', systemSpecs: '', eventType: 'system-built', eventDelta: 1, b2bTitle: '', b2bStatus: 'open' });
  const [expandedTasks, setExpandedTasks] = useState({});
  const [showArchive, setShowArchive] = useState(false);
  const [rdFilter, setRdFilter] = useState('all');
  // Outcome of the last R&D scan, shown ON the R&D card. runAction() reports
  // failures into `error`, which renders at the very bottom of a ~2,000 line
  // panel - so pressing "Run R&D scan now" on a card near the top gave no
  // feedback anywhere near the button, which is most of why it looked inert.
  const [rdStatus, setRdStatus] = useState(null);
  // Customisable KPI strip — which stat cards show (persisted per browser)
  const [kpiHidden, setKpiHidden] = useState(() => {
    try {
      const stored = localStorage.getItem('pctg.ownerPortal.kpiHidden');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  // Marketing drafts — Boss review + image attach + approve
  const [draftEdits, setDraftEdits] = useState({});
  const [draftOverride, setDraftOverride] = useState({});
  const [draftPicker, setDraftPicker] = useState('');
  const [gallery, setGallery] = useState([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [uploading, setUploading] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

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

  // Deep-link support: bell/sidebar set ownerFocus='manual-actions' → scroll to + flash the Manual actions card
  useEffect(() => {
    if (ownerFocus !== 'manual-actions') return;
    if (loading) return; // wait until data is rendered
    const t = setTimeout(() => {
      const el = document.getElementById('owner-manual-actions');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setFlashManual(true);
        setTimeout(() => setFlashManual(false), 2500);
      }
      setOwnerFocus(null);
    }, 120);
    return () => clearTimeout(t);
  }, [ownerFocus, loading, data, setOwnerFocus]);

  const runAction = async (action, payload = {}, opts = {}) => {
    setBusy(action);
    try {
      const res = await fetch('/api/owner-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      // MEASURED 2026-10-16: `await res.json()` here threw
      // "Unexpected token 'A', \"An error o\"... is not valid JSON" and that parser
      // message was all the Boss saw. A bare res.json() assumes the server
      // answered in JSON, which is false the moment an edge, a proxy or the
      // platform itself answers instead - a platform timeout page, a tunnel 502,
      // an auth wall. Those are the exact failures worth naming, and the parser
      // message hid all three behind a syntax complaint.
      const bodyText = await res.text();
      let json = null;
      try {
        json = bodyText ? JSON.parse(bodyText) : {};
      } catch {
        const snippet = bodyText.replace(/\s+/g, ' ').trim().slice(0, 160);
        throw new Error(
          `${action} got HTTP ${res.status} from the server, and it was not JSON. ${snippet || '(empty body)'}`
        );
      }
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Action failed');
      if (opts.after) opts.after(json);
      if (!opts.quiet) {
        setActionToast({ type: 'ok', text: json?.note || json?.detail || `${action} done.` });
      }
      await load({ silent: true });
    } catch (err) {
      const message = String(err?.message || err);
      setError(message);
      // opts.onError exists because `error` renders at the very bottom of this
      // ~2,000 line panel: a card near the top that fails gives no feedback
      // anywhere near the button that was pressed.
      if (opts.onError) opts.onError(message);
      if (!opts.quiet) setActionToast({ type: 'error', text: message });
    } finally {
      setBusy('');
    }
  };

  // ---- Marketing draft helpers (Boss review -> add image -> approve) ----
  //
  // The API returns ALL drafts for the history view, so this list used to keep
  // rendering approved and dismissed rows with a live Approve button on them.
  // That is why approving looked like "nothing happened": the post left the queue
  // but the card never did. This queue is now strictly the work still to do, which
  // is also what the "{n} open" counter on the header already reported.
  const drafts = (data?.marketingDrafts?.drafts || []).filter((d) => d.status === 'awaiting-image');

  const patchDraft = async (id, payload) => {
    setBusy(`draft:${id}`);
    try {
      const res = await fetch('/api/boss-inbox', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...payload }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Draft update failed');
      await load({ silent: true });
      return json;
    } catch (err) {
      setErrorMsg(String(err?.message || err));
      return null;
    } finally {
      setBusy('');
    }
  };

  const deleteDraft = async (id) => {
    setBusy(`draft-del:${id}`);
    try {
      const res = await fetch(`/api/boss-inbox?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.error || 'Draft delete failed');
      await load({ silent: true });
    } catch (err) {
      setErrorMsg(String(err?.message || err));
    } finally {
      setBusy('');
    }
  };

  const openPicker = async (id) => {
    setDraftPicker(id);
    if (!gallery.length && !galleryLoading) {
      setGalleryLoading(true);
      try {
        const res = await fetch('/api/generated');
        const json = await res.json();
        const items = Array.isArray(json?.items) ? json.items.filter((i) => i.kind === 'image' || i.kind === 'video') : [];
        setGallery(items.slice(0, 60));
      } catch {
        setGallery([]);
      } finally {
        setGalleryLoading(false);
      }
    }
  };

  const saveDraftMedia = async (draft, kind, url) => {
    const currentImage = draft.imageUrl || '';
    const currentVideo = draft.videoUrl || '';
    const imageUrl = kind === 'image' ? url : currentImage;
    const videoUrl = kind === 'video' ? url : currentVideo;
    const saved = await patchDraft(draft.id, { attachOnly: true, imageUrl, videoUrl });
    return Boolean(saved?.ok);
  };

  const uploadDraftMedia = async (draft, file) => {
    if (!file) return;
    const kind = file.type.startsWith('video/') ? 'video' : 'image';
    setUploading(draft.id);
    try {
      const capabilityRes = await fetch('/api/upload');
      const capability = await capabilityRes.json();
      if (!capabilityRes.ok) throw new Error(capability?.error || 'Unable to check upload configuration.');

      let url;
      if (capability.directUpload) {
        if (file.size > 20 * 1024 * 1024) throw new Error('Owner Portal attachments must be 20 MB or smaller.');
        const { upload } = await import('@vercel/blob/client');
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-160) || 'media';
        const folder = kind === 'video' ? 'videos' : 'images';
        const blob = await upload(`${folder}/${Date.now()}-${safeName}`, file, {
          access: 'private',
          contentType: file.type,
          handleUploadUrl: '/api/upload/blob',
          multipart: file.size > 5 * 1024 * 1024,
        });
        const finalizeRes = await fetch('/api/upload/finalize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: blob.url }),
        });
        const finalized = await finalizeRes.json();
        if (!finalizeRes.ok || !finalized?.url) {
          throw new Error(finalized?.error || 'The uploaded file could not be verified.');
        }
        url = finalized.url;
      } else {
        if (capability.error) throw new Error(capability.error);
        if (file.size > capability.serverUploadMax) {
          throw new Error(capability.notice || 'This file exceeds the server upload limit. Configure a Vercel Blob read/write token for direct uploads.');
        }
        const fd = new FormData();
        fd.append('files', file);
        fd.append('ownerMedia', 'true');
        const res = await fetch('/api/upload', { method: 'POST', body: fd });
        const json = await res.json();
        if (!res.ok || !json?.files?.[0]?.url) {
          throw new Error(json?.files?.[0]?.error || json?.error || 'Upload failed');
        }
        url = json.files[0].url;
      }
      if (!(await saveDraftMedia(draft, kind, url))) return;
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(String(err?.message || err));
    } finally {
      setUploading('');
    }
  };

  const approveDraftNow = async (draft) => {
    const imageUrl = draft.imageUrl || '';
    const videoUrl = draft.videoUrl || '';
    if (!imageUrl && !videoUrl) {
      setErrorMsg('Attach or pick an image or video first — approval needs the visual you created/selected.');
      return;
    }
    const override = draftOverride[draft.id] || {};
    let manualOverride;
    if (override.acknowledged) {
      if (!String(override.reason || '').trim()) {
        setErrorMsg('Enter a reason before using the manual quality-gate override.');
        return;
      }
      manualOverride = { acknowledged: true, reason: String(override.reason).trim() };
    }
    const res = await patchDraft(draft.id, { imageUrl, videoUrl, immediate: true, ...(manualOverride ? { manualOverride } : {}) });
    // patchDraft already surfaced any transport/API error via setErrorMsg.
    if (!res?.publish) return;

    setDraftPicker('');

    // Report what actually happened, per platform. No path here claims success
    // the publish did not achieve - the old code cleared the row and said nothing
    // while the API returned a status of 'published' for a post nobody had sent.
    const results = res.publish.platformResults || [];
    const okList = results.filter((r) => r.ok).map((r) => r.platform);
    const badList = results.filter((r) => !r.ok);
    const detail = badList.map((r) => `${r.platform}: ${r.error}`).filter(Boolean).join(' · ');

    if (res.published) {
      setErrorMsg('');
      setActionToast({ type: 'ok', text: `Published to ${okList.join(', ')}. It is live.` });
    } else if (res.partial) {
      setErrorMsg(`Only partly published — ${okList.join(', ') || 'nothing'} went out. Failed: ${detail}`);
      setActionToast({ type: 'error', text: 'Partly published — check the platforms before re-posting.' });
    } else if (res.publish.status === 'queued') {
      setErrorMsg(`Queued but not published yet: ${res.publish.error} The auto-pilot will retry it within a couple of minutes.`);
      setActionToast({ type: 'error', text: 'Queued, not published. The auto-pilot will retry.' });
    } else {
      setErrorMsg(`Publish failed — nothing went out. ${detail || res.publish.error || ''}`);
      setActionToast({ type: 'error', text: 'Publish failed — nothing was posted.' });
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

  const KPI_CARDS = [
    {
      key: 'leads',
      icon: Users,
      label: 'Leads on file',
      value: () => data?.leads?.count ?? '—',
      sub: () => `${data?.leads?.hotLeads || 0} hot · ${leadsByStatusText(data?.leads?.byStatus)}`,
    },
    {
      key: 'outreach',
      icon: Send,
      label: 'Outreach ready',
      value: () => data?.outreach?.ready ?? '—',
      sub: () => `${data?.outreach?.sent || 0} sent · ${data?.outreach?.errored || 0} errored`,
    },
    {
      key: 'drafts',
      icon: ImagePlus,
      label: 'Drafts awaiting you',
      value: () => data?.marketingDrafts?.open ?? '—',
      sub: () => 'need your image + approve',
    },
    {
      key: 'campaigns',
      icon: CalendarClock,
      label: 'Campaigns run',
      value: () => data?.autopilot?.campaigns ?? '—',
      sub: () => `${data?.autopilot?.publishes || 0} posts published`,
    },
    {
      key: 'rd',
      icon: FlaskConical,
      label: 'R&D implemented',
      value: () => data?.rdScout?.implementedCount ?? '—',
      sub: () => `${(data?.rdScout?.total || 0) - (data?.rdScout?.implementedCount || 0)} open findings`,
    },
    {
      key: 'health',
      icon: Bot,
      label: healthStyle.shortLabel || 'Apps',
      value: () => (() => { const h = appHealthCounts(data?.health?.apps); return h.total ? `${h.ok}/${h.total}` : '—'; })(),
      sub: () => <span className="capitalize">{data?.health?.summary || 'not checked yet'}</span>,
    },
  ];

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

      {/* Direct Line to AI Genie (CEO / COO) */}
      <CeoDirectPromptBox onRefresh={() => load({ silent: true })} />

      {/* Unified KPI strip — single source of truth across leads, outreach, social, workforce, drafts */}
      <section className="rounded-2xl border border-slate-800/70 bg-slate-900/40 p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] text-slate-400">
            <Gauge className="h-3.5 w-3.5 text-cyan-300" /> Your dashboard — pin the stats you want at a glance
          </p>
          <div className="flex flex-wrap items-center gap-1">
            {KPI_CARDS.map((c) => {
              const hidden = kpiHidden.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => {
                    setKpiHidden((prev) => {
                      const next = hidden ? prev.filter((k) => k !== c.key) : [...prev, c.key];
                      try { localStorage.setItem('pctg.ownerPortal.kpiHidden', JSON.stringify(next)); } catch {}
                      return next;
                    });
                  }}
                  title={hidden ? `Show ${c.label} card` : `Hide ${c.label} card`}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] transition-colors ${hidden ? 'border-slate-700/70 bg-slate-800/40 text-slate-500 hover:text-slate-300' : 'border-[var(--pctg-primary)]/40 bg-[var(--pctg-primary)]/10 text-cyan-200 hover:border-[var(--pctg-primary)]'}`}
                >
                  <c.icon className="h-3 w-3" /> {c.label}
                  {hidden ? <EyeOff className="h-3 w-3 opacity-60" /> : <Eye className="h-3 w-3 opacity-60" />}
                </button>
              );
            })}
            <span className="ml-1 text-[10px] text-slate-500">{kpiHidden.length ? `${KPI_CARDS.length - kpiHidden.length}/${KPI_CARDS.length} shown` : 'all shown'}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {KPI_CARDS.filter((c) => !kpiHidden.includes(c.key)).map((c) => {
            const tone = c.key === 'drafts' ? 'text-amber-300' : c.key === 'health' ? (healthStyle.cls.includes('emerald') ? 'text-emerald-300' : healthStyle.cls.includes('amber') ? 'text-amber-300' : healthStyle.cls.includes('rose') ? 'text-rose-300' : 'text-slate-400') : 'text-cyan-300';
            return <Stat key={c.key} icon={c.icon} label={c.label} value={c.value()} sub={c.sub()} tone={tone} />;
          })}
        </div>
      </section>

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

      {/* Agent insights — synthesised "what would I do next" from live state */}
      <Card>
        <SectionHeader icon={Sparkles} title="Agent insights — what the Genie would do next" info="A live synthesis of the workforce + lead + outreach + R&D state, ranked by impact. The Genie's own decision-maker showing its hand, so you always know the highest-value next action." right={<span className="text-[10px] uppercase tracking-wider text-slate-500">{data?.insights?.count || 0} · updated {relativeTime(data?.insights?.updatedAt)}</span>} />
        <div className="mt-4 space-y-2">
          {(data?.insights?.items || []).map((ik) => {
            const priStyle = PRIORITY_STYLES[String(ik.priority || 'LOW').toUpperCase()] || PRIORITY_STYLES.LOW;
            const InIcon = ik.type === 'alert' ? ShieldAlert : ik.type === 'opportunity' ? Target : ik.type === 'recommendation' ? Lightbulb : Activity;
            const isRdPending = ik.id === 'rd-top' && ik.findingId && ik.findingStatus !== 'implemented';
            const isOwnerOnly = ik.id === 'partners-ready' || ik.id === 'owner-blocker';
            return (
              <div key={ik.id} className="rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <InIcon className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                  <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${priStyle}`}>{ik.priority}</span>
                  <span className="min-w-0 truncate text-xs font-medium text-slate-200">{ik.title}</span>
                  <span className="ml-auto shrink-0 text-[10px] text-slate-500">{ik.type}</span>
                </div>
                {ik.detail && <div className="mt-1 text-[11px] leading-relaxed text-slate-400">{ik.detail}</div>}
                <div className="mt-1 flex items-center gap-2">
                  {ik.action && <span className="text-[11px] leading-relaxed text-cyan-200/90"><span className="font-semibold text-cyan-300">Do:</span> {ik.action}</span>}
                  {ik.source && <span className="ml-auto truncate font-mono text-[10px] text-slate-500" title={ik.source}>{ik.source}</span>}
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
                  <span className="text-[10px] text-slate-400 flex items-center gap-1 min-w-0">
                    {isRdPending ? (
                      <><Crown className="h-3 w-3 shrink-0 text-amber-400" /> Delegated execution under Genie CEO/COO manager guidance</>
                    ) : isOwnerOnly ? (
                      <><AlertTriangle className="h-3 w-3 shrink-0 text-amber-400/80" /> Owner decision — leave open or decline</>
                    ) : (
                      <><Zap className="h-3 w-3 shrink-0 text-cyan-400" /> Genie can run this now</>
                    )}
                  </span>
                  <div className="ml-auto flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => runAction(ik.id === 'rd-top' && ik.needsCeoDecision ? 'rd-ceo-review' : 'insight-implement', ik.id === 'rd-top' && ik.needsCeoDecision ? { id: ik.findingId } : { id: ik.id }, {})}
                      disabled={!!busy}
                      title={isRdPending ? 'Delegate to the Genie/app engineer to implement now' : isOwnerOnly ? 'This item needs the owner — auto-implement opens Manual actions' : 'Tell the Genie to run this next step now'}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--pctg-primary)] hover:bg-[var(--pctg-primary-dark)] px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-md disabled:opacity-50 transition-all"
                    >
                      {busy === 'insight-implement' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 fill-current" />}
                      <span>{ik.id === 'rd-top' && ik.needsCeoDecision ? 'Send to CEO' : 'Auto-implement'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.confirm('Remove this suggestion from the Agent insights card?') && runAction('insight-decline', { id: ik.id }, {})}
                      disabled={!!busy}
                      title="Decline — remove this suggestion from the card"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:border-red-500/40 hover:text-red-300 disabled:opacity-50 transition-all"
                    >
                      {busy === 'insight-decline' ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />}
                      <span>Decline</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {(data?.insights?.items || []).length === 0 && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-3 text-xs text-slate-500">No actions flagged right now — the business is healthy, leads are quiet and R&D has no open findings.</div>
          )}
        </div>
      </Card>

      {/* Manual actions needed — owner-only items, sorted by priority */}
      {data?.manualActions?.some((item) => item.kind === 'complaint') && (
        <Card id="owner-urgent-actions">
          <SectionHeader icon={AlertTriangle} title="Urgent actions" info="Customer messages containing complaint, refund or issue keywords from verified Meta webhooks. Review the original message before responding." />
          <div className="mt-3 space-y-3">
            {data.manualActions.filter((item) => item.kind === 'complaint').map((item) => (
              <div key={item.id} className="rounded-xl border border-rose-500/40 bg-rose-500/5 p-3">
                <p className="text-sm font-semibold text-rose-200">{item.title}</p>
                <p className="mt-2 whitespace-pre-wrap break-words text-xs text-slate-300">{item.detail}</p>
                <p className="mt-2 text-[11px] text-slate-500">{item.at}</p>
                <button type="button" disabled={!!busy} onClick={() => runAction('manual-action', { id: item.id, resolution: 'done', title: item.title }, {})} className="mt-3 rounded-lg border border-emerald-500/40 px-3 py-1.5 text-xs text-emerald-300 disabled:opacity-50">Mark resolved</button>
                <button type="button" disabled={!!busy} onClick={() => runAction('manual-action', { id: item.id, resolution: 'skip', title: item.title }, {})} className="ml-2 rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-300 disabled:opacity-50">Dismiss</button>
              </div>
            ))}
          </div>
        </Card>
      )}
      {((data?.manualActions && data.manualActions.some((item) => item.kind !== 'complaint')) || (data?.manualArchive && data.manualArchive.length > 0)) && (
        <Card id="owner-manual-actions">
          <SectionHeader icon={AlertTriangle} title="Manual actions needed" info="Items the Genie cannot handle alone — outreach leads, OEM/partnership applications, OAuth re-consents, blockers waiting on the owner. Sorted by priority. Mark done when you've actioned it, or skip if it's not needed." />
          <div className="mt-3 space-y-2">
            {data.manualActions.filter((item) => item.kind !== 'complaint').slice(0, 12).map((a, i) => {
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
                  <div className="mt-2 flex items-center gap-2">
                    {a.at && <span className="text-[10px] text-slate-500">{relativeTime(a.at)}</span>}
                    <div className="ml-auto flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => runAction('manual-action', { id: a.id, resolution: 'done', title: a.title }, {})}
                        disabled={!!busy}
                        title={a.url ? 'Mark as done — you completed this action' : 'Mark as done — you sent / completed this action'}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                      >
                        {busy === 'manual-action' ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Done
                      </button>
                      <button
                        type="button"
                        onClick={() => runAction('manual-action', { id: a.id, resolution: 'junk', title: a.title }, {})}
                        disabled={!!busy}
                        title="Junk this — noise/mis-targeted. Marks the lead junk and sets an 'ignore similar' rule so posts like this are never filed or staged again."
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        {busy === 'manual-action' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />} Junk
                      </button>
                      <button
                        type="button"
                        onClick={() => runAction('manual-action', { id: a.id, resolution: 'skip', title: a.title }, {})}
                        disabled={!!busy}
                        title="Skip this — not needed. Archived out of the list."
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-50"
                      >
                        <XCircle className="h-3 w-3" /> Skip
                      </button>
                      {a.postUrl ? (
                        <a
                          href={a.postUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open the original feed post to respond / reply directly"
                          className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> View feed post
                        </a>
                      ) : null}
                      {a.url ? (
                        <a
                          href={a.url}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-[var(--pctg-primary)] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#5448D0]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> {a.action || 'Open source'}
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setExpandedTasks((prev) => ({ ...prev, [`action:${a.id || i}`]: !prev[`action:${a.id || i}`] }))}
                          className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                        >
                          {expandedTasks[`action:${a.id || i}`] ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          {expandedTasks[`action:${a.id || i}`] ? 'Hide' : 'Recommended action'}
                        </button>
                      )}
                    </div>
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
            {(data.manualActions || []).length === 0 && (
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-3 text-xs text-emerald-200">Nothing left needing you — all manual actions are actioned or archived.</div>
            )}
          </div>
          {/* Archived (actioned / skipped) */}
          {(data?.manualArchive || []).length > 0 && (
            <div className="mt-3 border-t border-slate-800/60 pt-2">
              <button type="button" onClick={() => setShowArchive((v) => !v)} className="flex w-full items-center gap-2 px-1 py-1 text-[11px] font-medium text-slate-400 hover:text-slate-200">
                <Archive className="h-3.5 w-3.5" />
                Archived ({data.manualArchive.length})
                {showArchive ? <ChevronDown className="ml-auto h-3.5 w-3.5" /> : <ChevronRight className="ml-auto h-3.5 w-3.5" />}
              </button>
              {showArchive && (
                <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {data.manualArchive.map((e) => (
                    <div key={`${e.id}-${e.at}`} className="flex items-center gap-2 rounded-md border border-slate-800/70 bg-slate-900/40 px-2 py-1.5 text-[11px]">
                      <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${e.resolution === 'done' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : e.resolution === 'junk' ? 'border-rose-500/40 bg-rose-500/10 text-rose-300' : 'border-slate-600/60 bg-slate-800/60 text-slate-400'}`}>
                        {e.resolution === 'done' ? 'done' : e.resolution === 'junk' ? 'junked' : 'skipped'}
                      </span>
                      <span className="truncate text-slate-300">{e.title || e.id}</span>
                      {e.note && <span className="truncate text-slate-500" title={e.note}>· {e.note}</span>}
                      <span className="ml-auto shrink-0 text-slate-500">{relativeTime(e.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Marketing drafts — Boss reviews, edits, attaches media, approves */}
      {(drafts.length > 0 || data?.marketingDrafts?.open > 0) && (
        <Card id="owner-marketing-drafts">
          <SectionHeader icon={ImagePlus} title="Marketing drafts — awaiting your media & approval" info="Every marketing post is drafted as text first. Add an image or video, edit the copy if you want, then Approve & auto-post — it goes straight into the publish schedule. Only creator reposts and software/app adverts publish without this step." right={<span className="text-[10px] uppercase tracking-wider text-slate-500">{data?.marketingDrafts?.open || 0} open</span>} />
          {errorMsg && (
            <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{errorMsg}</div>
          )}
          <div className="mt-3 space-y-3">
            {drafts.map((d) => {
              const editing = draftEdits[d.id] !== undefined;
              const chosenImage = d.imageUrl || '';
              const chosenVideo = d.videoUrl || '';
              const hasMedia = Boolean(chosenImage || chosenVideo);
              return (
                <div key={d.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${d.kind === 'marketing' ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300' : 'border-purple-500/40 bg-purple-500/10 text-purple-300'}`}>{d.kind}</span>
                    <span className="truncate text-xs font-medium text-slate-200">{d.topic || 'Marketing post'}</span>
                    <span className="ml-auto flex items-center gap-1 text-[10px] text-slate-500"><CalendarClock className="h-3 w-3" /> due {relativeTime(d.scheduledAt)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[9px] uppercase tracking-wider text-slate-500">
                    {(d.platforms || []).map((p) => <span key={p} className="rounded border border-slate-700 bg-slate-900/70 px-1.5 py-0.5">{p}</span>)}
                    {d.note && <span className="normal-case tracking-normal text-slate-400">{d.note}</span>}
                  </div>
                  <div className="mt-2 whitespace-pre-wrap rounded-lg border border-slate-800/80 bg-slate-900/50 p-2 text-[11px] leading-relaxed text-slate-300">
                    {d.message}
                  </div>
                  {d.lastPublishError && (
                    <div className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-[11px] leading-relaxed text-rose-200">
                      <span className="font-semibold uppercase tracking-wider text-[9px]">Last attempt did not post: </span>
                      {String(d.lastPublishError).replace(/\([^)]*\b\d+\s*\/\s*100\b[^)]*\)/gi, '').replace(/\b\d+\s*\/\s*100\b/gi, '')}
                      {d.lastPublishGateReport?.findings?.length > 0 && (
                        <ul className="mt-2 list-disc space-y-1 pl-4">
                          {d.lastPublishGateReport.findings.map((finding, index) => (
                            <li key={`${finding.id || finding.label}-${index}`}>
                              <strong>{finding.label}: </strong>{String(finding.notes?.[0] || 'The quality check identified an issue.').replace(/\b\d+\s*\/\s*100\b/gi, '')}
                              {finding.fix && <span className="block text-rose-100/80">Fix: {String(finding.fix).replace(/\b\d+\s*\/\s*100\b/gi, '')}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {d.specs && (
                    <div className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/5 p-2">
                      <div className="mb-1 flex items-center gap-1.5 text-[9px] uppercase tracking-wider text-amber-300/80">
                        <Cpu className="h-3 w-3" /> Real build spec — match your image to these exact components
                      </div>
                      <div className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-amber-100/90">
                        {d.specs}
                      </div>
                    </div>
                  )}
                  {/* Edit text */}
                  <details className="mt-2" open={draftEdits[d.id] !== undefined} onToggle={(e) => { if (e.currentTarget.open && draftEdits[d.id] === undefined) setDraftEdits((prev) => ({ ...prev, [d.id]: d.message })); }}>
                    <summary className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:border-[var(--pctg-primary)]/50">
                      <Pencil className="h-3 w-3" /> Edit text
                    </summary>
                    <div className="mt-2">
                      <textarea
                        value={draftEdits[d.id] ?? d.message}
                        onChange={(e) => setDraftEdits((prev) => ({ ...prev, [d.id]: e.target.value }))}
                        rows={6}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950/80 p-2 font-mono text-[11px] text-slate-200 focus:border-[var(--pctg-primary)] focus:outline-none"
                      />
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => { const r = await patchDraft(d.id, { message: draftEdits[d.id] }); if (r?.ok) setDraftEdits((prev) => { const n = { ...prev }; delete n[d.id]; return n; }); }}
                          disabled={!!busy}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pctg-primary)] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#5448D0] disabled:opacity-50"
                        >
                          {busy === `draft:${d.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Save text
                        </button>
                        <button
                          type="button"
                          onClick={() => setDraftEdits((prev) => { const n = { ...prev }; delete n[d.id]; return n; })}
                          className="rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-rose-300"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </details>
                  {/* Media picker */}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openPicker(d.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${hasMedia ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'}`}
                    >
                      <ImagePlus className="h-3 w-3" /> {hasMedia ? 'Change media' : 'Add image or video'}
                    </button>
                    {chosenImage && (
                      <>
                        {(() => {
                          const url = chosenImage;
                          // Check if it's a valid image URL
                          const imagePath = (() => { try { return new URL(url, 'https://studio.invalid').searchParams.get('p') || url; } catch { return url; } })();
                          const isImageUrl = /\.(jpg|jpeg|png|gif|webp|avif)(?:[?#].*)?$/i.test(imagePath);
                          const isLocal = url.startsWith('/uploads/') || url.includes('generated');
                          if (isImageUrl || isLocal) {
                            return (
                              <img src={chosenImage} alt="Selected image" className="h-16 w-24 rounded-md border border-emerald-500/30 object-cover" />
                            );
                          }
                          return (
                            <a href={chosenImage} target="_blank" rel="noreferrer" className="max-w-[180px] truncate rounded border border-emerald-500/30 px-2 py-1 text-[10px] text-emerald-300">{chosenImage}</a>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => saveDraftMedia(d, 'image', '')}
                          className="rounded-lg border border-slate-700 bg-slate-800/70 px-2 py-1 text-[11px] text-slate-400 hover:text-rose-300"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </>
                    )}
                    {chosenVideo && (
                      <>
                        <video src={chosenVideo} controls preload="metadata" className="h-16 w-24 rounded-md border border-emerald-500/30 bg-slate-950 object-cover" />
                        <button type="button" onClick={() => saveDraftMedia(d, 'video', '')} title="Remove attached video" className="rounded-lg border border-slate-700 bg-slate-800/70 px-2 py-1 text-[11px] text-slate-400 hover:text-rose-300"><X className="h-3 w-3" /></button>
                      </>
                    )}
                    <div className="ml-auto flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => deleteDraft(d.id)}
                        disabled={!!busy}
                        title="Dismiss this draft"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-50"
                      >
                        {busy === `draft-del:${d.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />} Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => approveDraftNow(d)}
                        disabled={!!busy || !hasMedia}
                        title={hasMedia ? 'Approve & auto-post — schedules with your attached media' : 'Attach an image or video first'}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pctg-primary)] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#5448D0] disabled:opacity-40"
                      >
                        {busy === `draft:${d.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />} Approve & auto-post
                      </button>
                    </div>
                  </div>
                  <details className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/5 p-2">
                    <summary className="cursor-pointer text-[11px] font-semibold text-amber-200">Manual quality-gate override</summary>
                    <p className="mt-1 text-[10px] text-amber-100/70">Only used if the quality gate blocks publication. The gate still runs and its findings remain recorded.</p>
                    <label className="mt-2 flex items-start gap-2 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={draftOverride[d.id]?.acknowledged === true}
                        onChange={(e) => setDraftOverride((prev) => ({ ...prev, [d.id]: { ...prev[d.id], acknowledged: e.target.checked } }))}
                        className="mt-0.5 accent-amber-400"
                      />
                      I reviewed the gate findings and accept responsibility for publishing this post.
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={draftOverride[d.id]?.reason || ''}
                      onChange={(e) => setDraftOverride((prev) => ({ ...prev, [d.id]: { ...prev[d.id], reason: e.target.value } }))}
                      placeholder="Reason for overriding the gate"
                      className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950/80 px-2 py-1.5 text-[11px] text-slate-200"
                    />
                  </details>
                  {draftPicker === d.id && (
                    <div className="mt-2 rounded-lg border border-slate-700 bg-slate-900/70 p-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{galleryLoading ? 'Loading media…' : 'Choose an image or video from your library'}</span>
                        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:border-[var(--pctg-primary)]/50">
                          {uploading === d.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Upload…
                          <input
                            type="file"
                            accept="image/*,video/mp4,video/webm,video/quicktime"
                            className="hidden"
                            onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadDraftMedia(d, f); e.target.value = ''; }}
                          />
                        </label>
                        <button type="button" onClick={() => setDraftPicker('')} className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-400 hover:text-rose-300"><X className="h-3 w-3" /></button>
                      </div>
                      <div className="mt-2 grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                        {gallery.map((g) => (
                          <button
                            key={`${g.kind}-${g.name}`}
                            type="button"
                            onClick={async () => { const kind = g.kind === 'video' || isVideoMediaUrl(g.url) ? 'video' : 'image'; if (await saveDraftMedia(d, kind, g.url)) setDraftPicker(''); }}
                            className={`group relative aspect-square overflow-hidden rounded-md border ${chosenImage === g.url || chosenVideo === g.url ? 'border-emerald-500/60 ring-1 ring-emerald-500/40' : 'border-slate-700 hover:border-[var(--pctg-primary)]/60'}`}
                          >
                            {g.kind === 'video' || isVideoMediaUrl(g.url)
                              ? <video src={g.url} aria-label={g.name} className="h-full w-full object-cover" preload="metadata" muted />
                              : <img src={g.url} alt={g.name} className="h-full w-full object-cover" loading="lazy" />}
                            {(chosenImage === g.url || chosenVideo === g.url) && <span className="absolute right-1 top-1 rounded-full bg-emerald-500/90 p-0.5"><Check className="h-2.5 w-2.5 text-white" /></span>}
                          </button>
                        ))}
                        {!galleryLoading && gallery.length === 0 && (
                          <div className="col-span-full py-3 text-center text-[11px] text-slate-500">No generated images or videos yet — upload one from your folder or use the URL below.</div>
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="…or paste an image/video URL (/generated/…, /uploads/…, https://…)"
                          defaultValue=""
                          onKeyDown={async (e) => { if (e.key === 'Enter') { const v = e.currentTarget.value.trim(); if (v && await saveDraftMedia(d, isVideoMediaUrl(v) ? 'video' : 'image', v)) setDraftPicker(''); } }}
                          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950/80 px-2 py-1.5 text-[11px] text-slate-200 focus:border-[var(--pctg-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={async (e) => { const input = e.currentTarget.previousElementSibling; const v = input?.value?.trim?.(); if (v && await saveDraftMedia(d, isVideoMediaUrl(v) ? 'video' : 'image', v)) setDraftPicker(''); }}
                          className="rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white"
                        >
                          Use URL
                        </button>
                      </div>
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

      {/* Process insights - lightweight analytics from existing records (R&D cc1ee00faf) */}
      <Card>
        <SectionHeader icon={Activity} title="Process insights - what the pipeline is doing" info="Computed from records already on disk: leads captured per day, lead status mix, and workforce agent run reliability. No ML, no new service. Numbers reconcile with the underlying lead CSV and workforce job history." right={<div className="flex items-center gap-3"><a href="/api/owner-portal/handover" target="_blank" rel="noreferrer" className="text-[10px] uppercase tracking-wider text-[var(--pctg-primary)] hover:text-[#e0313f]">Client handover (print/PDF)</a><span className="text-[10px] uppercase tracking-wider text-slate-500">updated {relativeTime(data?.processInsights?.generatedAt)}</span></div>} />
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500 mb-2">Leads captured (last {data?.processInsights?.windowDays || 14} days)</div>
            <div className="flex items-end gap-1 h-16">
              {(data?.processInsights?.leads?.byDay || []).map((d) => {
                const max = Math.max(1, ...(data?.processInsights?.leads?.byDay || []).map((x) => x.count));
                const h = Math.round((d.count / max) * 100);
                return <div key={d.date} title={`${d.date}: ${d.count}`} className="flex-1 bg-slate-800 rounded-t" style={{ height: `${Math.max(4, h)}%` }} />;
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-400">
              <span>Total {data?.processInsights?.leads?.total ?? 0}</span>
              <span>In window {data?.processInsights?.leads?.inWindow ?? 0}</span>
              {Object.entries(data?.processInsights?.leads?.byStatus || {}).map(([k, v]) => <span key={k} className="rounded bg-slate-800/60 px-1.5 py-0.5">{k}: {v}</span>)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500 mb-2">Agent runs</div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 px-2 py-2"><div className="text-slate-500">Jobs</div><div className="text-slate-100 font-medium">{data?.processInsights?.agents?.totalJobs ?? 0}</div></div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 px-2 py-2"><div className="text-slate-500">Runs</div><div className="text-slate-100 font-medium">{data?.processInsights?.agents?.totalRuns ?? 0}</div></div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 px-2 py-2"><div className="text-slate-500">Errors</div><div className="text-rose-300 font-medium">{data?.processInsights?.agents?.totalErrors ?? 0} ({data?.processInsights?.agents?.errorRate ?? 0}%)</div></div>
            </div>
            <div className="mt-2 text-[11px] text-slate-500">
              Failed runs (30d): {data?.processInsights?.agents?.failedRuns30d ?? 0} of {data?.processInsights?.agents?.totalRuns30d ?? 0}.
              Median sweep-to-qualified: {data?.processInsights?.medianSweepToQualifiedDays == null ? 'n/a' : data.processInsights.medianSweepToQualifiedDays + ' days'} - {data?.processInsights?.medianSweepToQualifiedNote}
            </div>
            <div className="mt-2 max-h-40 overflow-y-auto space-y-1">
              {(data?.processInsights?.agents?.perJob || []).filter((j) => j.errors > 0 || j.runs > 0).slice(0, 8).map((j) => (
                <div key={j.id} className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="truncate flex-1">{j.name}</span>
                  <span className="text-slate-500">{j.done}✓ {j.errors}✗</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* Sticky action toast. MEASURED 2026-10-04: runAction reported failures
          into panel-level `error`, which renders at the bottom of this panel,
          so buttons in earlier cards (e.g. Go / Implement in the R&D card)
          appeared to do nothing. Sticky + at the top of the render means every
          CTA's outcome is visible from wherever the Boss pressed it. */}
      {actionToast && (
        <div
          role="status"
          className="sticky top-2 z-20 mb-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs shadow-lg backdrop-blur ${
            actionToast.type === 'error'
              ? 'border-amber-500/50 bg-amber-950/90 text-amber-100'
              : 'border-emerald-500/50 bg-emerald-950/90 text-emerald-100'
          }"
        >
          <span className="flex-1 leading-relaxed">{actionToast.text}</span>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] uppercase tracking-wider opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* R&D scout — 24/7 app + market-gap research */}
      <Card>
        <SectionHeader
          icon={FlaskConical}
          title="R&D scout — 24/7 app + market research"
          info="Rotates deep-dives into Aigen, PCTG Optimizer, Crimson OS and the AI Builder for design/layout/function/feature improvements, plus scouting for market gaps worth filling. Full log in docs/rd-scout.md."
          right={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  runAction(
                    'rd-scan',
                    {},
                    {
                      after: (json) =>
                        setRdStatus({
                          ok: json?.status !== 'error' && json?.persisted !== false,
                          note: json?.note || 'Scan finished with no detail returned.',
                        }),
                      onError: (message) => setRdStatus({ ok: false, note: `Scan could not run: ${message}` }),
                    }
                  )
                }
                disabled={!!busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-white hover:border-[var(--pctg-primary)]/50 disabled:opacity-50"
              >
                {busy === 'rd-scan' ? <Loader2 className="h-3 w-3 animate-spin" /> : <FlaskConical className="h-3 w-3" />} Run R&D scan now
              </button>
            </div>
          }
        />
        {rdStatus && (
          <p
            className={`mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
              rdStatus.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
            }`}
          >
            {rdStatus.note}
          </p>
        )}
        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <Stat icon={FlaskConical} label="Findings logged" value={data?.rdScout?.total || 0} tone="text-violet-300" />
          <Stat icon={CheckCircle2} label="Implemented" value={data?.rdScout?.implementedCount || 0} tone="text-emerald-300" />
          <Stat icon={Target} label="Runs" value={data?.rdScout?.runCount || 0} />
          <Stat icon={TrendingUp} label="Last scan" value={relativeTime(data?.rdScout?.updatedAt)} sub={data?.rdScout?.lastAgenda || '—'} />
        </div>

        {/* Filter Tabs */}
        <div className="mt-4 flex items-center gap-1.5 border-b border-slate-800 pb-2">
          {[
            { id: 'all', label: `All (${(data?.rdScout?.recent || []).length})` },
            { id: 'pending', label: `Ready to implement (${(data?.rdScout?.recent || []).filter(f => f.workflow?.readyToImplement).length})` },
            { id: 'ceo', label: `CEO workflow (${(data?.rdScout?.recent || []).filter(f => f.workflow?.needsCeoReview).length})` },
            { id: 'blocked', label: `Engineering blocked (${(data?.rdScout?.recent || []).filter(f => f.workflow?.lane === 'engineering-blocked').length})` },
            { id: 'rejected', label: `Rejected (${(data?.rdScout?.recent || []).filter(f => f.status === 'rejected').length})` },
            { id: 'implemented', label: `Implemented (${(data?.rdScout?.recent || []).filter((f) => f.status === 'implemented').length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRdFilter(tab.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                rdFilter === tab.id
                  ? 'bg-slate-800 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-3 max-h-96 space-y-2.5 overflow-y-auto pr-1">
          {(data?.rdScout?.recent || [])
            .filter((f) => {
              if (rdFilter === 'pending') return !!f.workflow?.readyToImplement;
              if (rdFilter === 'ceo') return !!f.workflow?.needsCeoReview;
              if (rdFilter === 'blocked') return f.workflow?.lane === 'engineering-blocked';
              if (rdFilter === 'rejected') return f.status === 'rejected';
              if (rdFilter === 'implemented') return f.status === 'implemented';
              return true;
            })
            .map((f) => {
              const isImplemented = f.status === 'implemented';
              const priStyle = PRIORITY_STYLES[String(f.priority || '').toUpperCase()] || PRIORITY_STYLES.LOW;
              const isExpanded = !!expandedTasks[`rd:${f.id}`];

              return (
                <div
                  key={f.id}
                  className={`rounded-xl border p-3 transition-all ${
                    isImplemented
                      ? 'border-emerald-500/30 bg-slate-900/70 shadow-[0_0_15px_rgba(16,185,129,0.05)]'
                      : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${priStyle}`}>{f.priority}</span>
                    <span className="rounded-full border border-slate-700 bg-slate-800/60 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-slate-400">{f.category}</span>
                    <span className="rounded-full border border-slate-700 bg-slate-800/60 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-300">Effort {f.effort}</span>

                    {isImplemented ? (
                      <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold text-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Implemented ✓
                      </span>
                    ) : (
                      <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[9px] font-medium text-cyan-300 flex items-center gap-1">
                        <Lightbulb className="h-3 w-3 text-cyan-400" /> {f.workflow?.label || f.status}
                      </span>
                    )}

                    <span className="min-w-0 font-medium text-xs text-slate-100">{f.title}</span>
                  </div>

                  {f.workflow?.blocker && <p className="mt-2 text-xs text-amber-300">{f.workflow.blocker}</p>}
                  {f.why && <div className="mt-1.5 text-[11px] leading-relaxed text-slate-400">{f.why}</div>}
                  {f.action && (
                    <div className="mt-1 text-[11px] leading-relaxed text-cyan-200/90">
                      <span className="font-semibold text-cyan-300">Suggested Action:</span> {f.action}
                    </div>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-800/60 pt-2">
                    {f.source && (
                      <span className="max-w-[280px] truncate font-mono text-[10px] text-slate-500" title={f.source}>
                        {f.source}
                      </span>
                    )}
                    <span className="text-[10px] text-slate-500">{relativeTime(f.at)}</span>

                    <div className="ml-auto flex items-center gap-2">
                      {!isImplemented ? (
                        <button
                          type="button"
                          onClick={() =>
                            runAction(
                              f.workflow?.needsCeoReview ? 'rd-ceo-review' : 'rd-implement',
                              { id: f.id },
                              {
                                onError: (message) => setRdNotice((p) => ({ ...p, [f.id]: { type: 'error', text: message } })),
                                after: (json) =>
                                  setRdNotice((p) => ({
                                    ...p,
                                    [f.id]: { type: 'ok', text: json?.note || json?.detail || 'R&D action completed.' },
                                  })),
                              },
                            )
                          }
                          disabled={!!busy || (!f.workflow?.readyToImplement && !f.workflow?.needsCeoReview)}
                          title={f.workflow?.needsCeoReview ? "Send to Genie CEO for a decision before engineering" : f.workflow?.blocker || "Implement this CEO-approved finding"}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pctg-primary)] hover:bg-[var(--pctg-primary-dark)] px-3 py-1.5 text-xs font-semibold text-white shadow-md disabled:opacity-50 transition-all"
                        >
                          {busy === 'rd-implement' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                          <span>{f.workflow?.needsCeoReview ? 'Send to CEO' : f.workflow?.readyToImplement ? 'Go / Implement' : 'Not ready'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setExpandedTasks((prev) => ({ ...prev, [`rd:${f.id}`]: !prev[`rd:${f.id}`] }))}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                        >
                          {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          <span>{isExpanded ? 'Hide Sign-Off & Deliverables' : 'View Implementation Details'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline result for Go / Implement.
                      MEASURED 2026-10-04: the Boss reported "nothing happens" when
                      pressing this button. The button was wired correctly and the API
                      answered HTTP 400 with a specific reason:
                        Refused: block references undeclared identifier "Software"
                      ...which `runAction` threw into the panel-level `error` state.
                      That state renders at the very bottom of this ~2,000 line panel,
                      while this card sits in section 11 - so the failure was real,
                      correct, and invisible from where the button was pressed.
                      runAction already supports opts.onError/opts.after for exactly
                      this; this button was passing an empty opts object. */}
                  {rdNotice[f.id] && (
                    <div
                      role="status"
                      className={`mt-2 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed ${
                        rdNotice[f.id].type === 'error'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      }`}
                    >
                      <span className="flex-1">{rdNotice[f.id].text}</span>
                      <button
                        type="button"
                        onClick={() => setRdNotice((p) => { const n = { ...p }; delete n[f.id]; return n; })}
                        className="shrink-0 text-[10px] uppercase tracking-wider opacity-70 hover:opacity-100"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {/* Expanded Implementation Details */}
                  {isImplemented && isExpanded && (
                    <div className="mt-3 space-y-2 rounded-lg border border-emerald-500/20 bg-slate-950/80 p-3 text-xs">
                      <div className="flex items-center gap-2 text-emerald-300 font-semibold text-[11px]">
                        <Crown className="h-3.5 w-3.5 text-amber-400" /> Executive Manager Guidance (AI Genie CEO/COO)
                      </div>
                      <p className="rounded border border-slate-800 bg-slate-900/80 p-2 text-[11px] leading-relaxed text-slate-300">
                        {f.managerGuidance || f.implementation?.managerGuidance || 'Approved with full executive authority under CEO/COO standards.'}
                      </p>

                      <div className="flex items-center gap-2 pt-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-500">Executing Agent:</span>
                        <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-300 flex items-center gap-1">
                          <Bot className="h-3 w-3" /> {f.assignedAgent || f.implementation?.assignedAgent || 'Specialist Agent'}
                        </span>
                        {f.implementedAt && (
                          <span className="ml-auto text-[10px] text-slate-500">Completed {relativeTime(f.implementedAt)}</span>
                        )}
                      </div>

                      {f.implementation?.executionSummary && (
                        <div className="pt-1">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">Execution Summary:</div>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{f.implementation.executionSummary}</p>
                        </div>
                      )}

                      {Array.isArray(f.implementation?.deliverables) && f.implementation.deliverables.length > 0 && (
                        <div className="pt-1">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">Deliverables Produced:</div>
                          <ul className="mt-1 space-y-1 pl-3 text-[11px] text-slate-300 list-disc">
                            {f.implementation.deliverables.map((d, di) => (
                              <li key={di} className="leading-relaxed">{d}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          {(data?.rdScout?.recent || []).length === 0 && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-3 text-xs text-slate-500">
              No R&D findings yet — run a scan now or wait for the <span className="font-mono text-slate-400">rd-scout</span> workforce job.
            </div>
          )}
        </div>
      </Card>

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
                      <VideoOff className="h-4 w-4 text-slate-400" />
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
          <SectionHeader icon={MessageSquareReply} title="Lead responses / outreach" info="Staged + sent outreach messages from .local/outreach.json. The quality gate flags junk that must NEVER be sent (newsletters, MIME/CSS scrapes, security notices). Approve individual items or send the batch — only clean items go out, and only via a connected channel (WhatsApp/Messenger/email)." />
          <div className="mt-4 grid grid-cols-4 gap-3">
            <Stat icon={Send} label="Ready" value={outreach.ready || 0} tone="text-amber-300" />
            <Stat icon={CheckCircle2} label="Sent" value={outreach.sent || 0} tone="text-emerald-300" />
            <Stat icon={ShieldAlert} label="Skipped (junk)" value={outreach.skipped || 0} tone="text-rose-400" />
            <Stat icon={ShellIcon} label="Failed" value={outreach.errored || 0} tone="text-rose-300" />
          </div>

          {/* Quality gate + batch send controls */}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/60 pt-3">
            <button
              type="button"
              onClick={() => runAction('outreach-gate', {}, {})}
              disabled={!!busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-[11px] font-semibold text-white hover:border-[var(--pctg-primary)]/50 disabled:opacity-50"
            >
              {busy === 'outreach-gate' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5" />} Re-run quality gate
            </button>
<button
              type="button"
              onClick={() => runAction('outreach-send', {}, {})}
              disabled={!!busy || !(outreach.readyItems?.some((i) => i.sendable && !i.junk?.junk))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pctg-primary)] hover:bg-[var(--pctg-primary-dark)] px-3 py-1.5 text-[11px] font-semibold text-white shadow-md disabled:opacity-40 disabled:saturate-50 transition-all"
            >
              {busy === 'outreach-send' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send approved queue
            </button>
            <button
              type="button"
              onClick={() => window.confirm('Re-pitch ready messages whose quoted price is not backed by the lead budget (e.g. model numbers as £ figures)? This regenerates the message so no hallucinated prices ship.') && runAction('outreach-reprice', {}, {})}
              disabled={!!busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
              title="Regenerate messages with undefendable quoted prices"
            >
              {busy === 'outreach-reprice' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Reprice check
            </button>
            <span className="ml-auto text-[10px] text-slate-500">
              {outreach.readyItems?.filter((i) => i.sendable && !i.junk?.junk).length || 0} clean &amp; sendable · {outreach.readyItems?.filter((i) => i.channel === 'manual').length || 0} manual (Reddit/forum)
            </span>
          </div>

          {/* Review queue */}
          <div className="mt-3 text-[10px] uppercase tracking-[0.18em] text-slate-500">Review queue · approval required to send</div>
          <div className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
            {(outreach.readyItems || []).map((it) => {
              const isManual = it.channel === 'manual';
              const isJunk = it.junk?.junk;
              return (
                <div key={it.id} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${isJunk ? 'border-rose-500/40 bg-rose-500/10 text-rose-300' : isManual ? 'border-slate-700 bg-slate-800/70 text-slate-400' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>
                      {isJunk ? 'junk' : isManual ? 'manual' : 'ready'}
                    </span>
                    <span className="text-slate-400">{it.channel}</span>
                    {it.score > 0 && <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[9px] text-cyan-300">{it.score}</span>}
                    <span className="ml-auto shrink-0 text-slate-400">{relativeTime(it.createdAt)}</span>
                  </div>
                  {isJunk && it.junk?.reason && <div className="mt-1 text-[10px] text-rose-300/90"><span className="font-semibold">Blocked:</span> {it.junk.reason}</div>}
                  <div className="mt-1 truncate text-slate-400" title={it.to}>{String(it.to || '').replace(/^mailto:/i, '')}</div>
                  <div className="mt-1 text-slate-500">{String(it.leadSnippet || '').slice(0, 160)}</div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setExpandedTasks((p) => ({ ...p, [`osend:${it.id}`]: !p[`osend:${it.id}`] }))}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 text-[10px] font-medium text-slate-300 hover:text-white"
                    >
                      {expandedTasks[`osend:${it.id}`] ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} Preview message
                    </button>
                    {!isJunk && isManual ? (
                      <>
                        {it.mode === 'comment' && it.postUrl ? (
                          <>
<button
                              type="button"
                              onClick={() => copyText(`rcopy:${it.id}`, String(it.message || ''))}
                              disabled={it.kind !== 'reddit-pc-review'}
                              title={it.kind === 'reddit-pc-review' ? 'Read the draft and check the subreddit rules before posting.' : 'Older generic draft. Open the thread to write your own reply.'}
                              className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 text-[10px] font-semibold text-slate-300 hover:text-white"
                            >
                              {copiedId === `rcopy:${it.id}` ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />} {copiedId === `rcopy:${it.id}` ? 'Copied' : 'Copy reply'}
                            </button>
                            <a
                              href={it.postUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Check that the thread is still open and follow the subreddit rules."
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--pctg-primary)]/40 bg-[var(--pctg-primary)]/10 px-2 py-1 text-[10px] font-semibold text-[var(--pctg-primary)] hover:bg-[var(--pctg-primary)]/20"
                            >
                              <ExternalLink className="h-3 w-3" /> Reply on Reddit
                            </a>
                            {it.kind === 'reddit-pc-review' ? (
                              <button
                                type="button"
                                onClick={() => runAction('reddit-reply-posted', { id: it.id }, {})}
                                disabled={!!busy}
                                className="rounded-md border border-slate-700 px-2 py-1 text-[10px] text-slate-300 disabled:opacity-50"
                              >
                                Mark posted
                              </button>
                            ) : <span className="text-[10px] text-amber-300">Older generic draft</span>}
                          </>
                        ) : (
                          <span className="ml-auto text-[10px] text-slate-500">Needs Reddit/manual reply — not auto-sendable</span>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => runAction('outreach-send', { ids: [it.id] }, {})}
                        disabled={!!busy || isJunk}
                        title={isJunk ? 'Blocked by quality gate' : 'Send now'}
                        className="ml-auto inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
                      >
                        {busy === 'outreach-send' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />} Send
                      </button>
                    )}
                    {!isJunk && (
                      <button
                        type="button"
                        onClick={() => runAction('outreach-skip', { id: it.id, skip: true, note: 'Skipped by owner in review.' }, {})}
                        disabled={!!busy}
                        title="Skip this lead — not a fit."
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 text-[10px] font-semibold text-slate-300 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-40"
                      >
                        <XCircle className="h-3 w-3" /> Skip
                      </button>
                    )}
                  </div>
                  {expandedTasks[`osend:${it.id}`] && (
                    <div className="mt-2 rounded-md border border-slate-800 bg-slate-950/60 p-2">
                      <div className="text-[10px] text-slate-500">{it.emailSubject || 'Draft message'}</div>
                      <div className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-300">{String(it.message || '').slice(0, 500)}</div>
                    </div>
                  )}
                </div>
              );
            })}
            {(outreach.readyItems || []).length === 0 && <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-3 text-xs text-emerald-200">Nothing waiting — all ready items handled, sent, or gated as junk.</div>}
          </div>

          {/* Recently sent / errored */}
          <div className="mt-3 text-[10px] uppercase tracking-[0.18em] text-slate-500">Recent activity</div>
          <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto pr-1">
            {(outreach.recent || []).filter((it) => it.status !== 'ready').map((it) => (
              <div key={it.id} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-1.5 text-[11px]">
                <div className="flex items-center gap-2">
                  <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${it.status === 'sent' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : it.status === 'error' ? 'border-rose-500/30 bg-rose-500/10 text-rose-300' : 'border-slate-700 bg-slate-800/60 text-slate-400'}`}>{it.status}</span>
                  <span className="text-slate-400">{it.channel}</span>
                  <span className="ml-auto text-slate-400">{relativeTime(it.createdAt)}</span>
                </div>
                <div className="mt-1 truncate text-slate-400">{String(it.message || '').slice(0, 100)}</div>
              </div>
            ))}
            {(outreach.recent || []).filter((it) => it.status !== 'ready').length === 0 && <div className="text-xs text-slate-500">No outreach sent yet.</div>}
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
                    <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-700 bg-slate-950 text-slate-400"><Wrench className="h-4 w-4" /></div>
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
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Last export:{' '}
                {(() => {
                  // Show when it ran, not the URL. `file` is now a working
                  // /api/owner-portal/csv link because the artefact lives in a
                  // temp dir Next does not serve, so printing it as though it
                  // were a filename was misleading.
                  const at = data.lastCsvExport.at;
                  return at && !Number.isNaN(Date.parse(at))
                    ? new Date(at).toLocaleString('en-GB')
                    : 'recently';
                })()}{' '}
                ({data.lastCsvExport.rows} rows)
                <a
                  href={data.lastCsvExport.file}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1 text-[11px] text-white hover:border-[var(--pctg-primary)]/50"
                >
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
