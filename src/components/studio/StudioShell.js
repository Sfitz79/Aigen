'use client';

import { useEffect, useState } from 'react';
import { StudioProvider, useStudio } from './StudioContext.js';
import { KOKORO_VOICES } from './constants.js';
import { SettingsField } from './StudioUi.js';
import { PCard } from '../pctg-ui.js';
import Sidebar from './Sidebar.js';
import TopBar from './TopBar.js';
import {
  Bot, Loader2, Settings, Copy, Check, X,
  Globe, Lock, CircleDot, Volume2,
} from 'lucide-react';

function ShellContent({ children }) {
  const {
    activeTab, setActiveTab, activeTabMeta, activeSection,
    backend, settings, setSettings, saveSettings, settingsOpen, setSettingsOpen,
    authEnabled, lanUrl,
    toasts,
    sampleGenieVoice, applyVoiceSettings, samplingVoice, sampleError, applyingVoice,
    copiedId, copyText, setSettingsVersion,
  } = useStudio();

  const [showOnboarding, setShowOnboarding] = useState(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('aigen-onboarding-complete') !== 'true';
  });

  // Server-backed owner mode. Seeded from the cached local value so the first paint
  // matches, then confirmed against /api/owner-mode on mount - localStorage is a cache
  // and must never be treated as the source of truth, which is the bug this replaces.
  const [ownerMode, setOwnerMode] = useState(() => {
    if (typeof window === 'undefined') return 'ai-ceo';
    return localStorage.getItem('aigen-owner-mode') === 'owner' ? 'owner' : 'ai-ceo';
  });
  const [ownerModeSaving, setOwnerModeSaving] = useState(false);
  const [ownerModeError, setOwnerModeError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/owner-mode')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (active && j?.ok) setOwnerMode(j.ownerMode === 'owner' ? 'owner' : 'ai-ceo');
      })
      .catch(() => { /* the cached value stands */ });
    return () => { active = false; };
  }, []);

  const completeOnboarding = (mode = 'ai-ceo') => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('aigen-onboarding-complete', 'true');
      localStorage.setItem('aigen-owner-mode', mode);
    }
    setShowOnboarding(false);
    setActiveTab('home');

    /*
     * PERSIST IT FOR REAL, ON THE SERVER.
     *
     * Measured 2026-10-09: this function only wrote localStorage. `aigen-owner-mode`
     * was read NOWHERE in the codebase, so the "AI CEO mode" and "Owner mode" buttons
     * were functionally identical - the only effect either had was hiding this card.
     * The Boss was being offered a decision that changed nothing, and because it was
     * browser-local there was no server-side mode for the workforce, the brief or the
     * Genie to read.
     *
     * The mode now lives in settings.json via /api/owner-mode, so it is real,
     * server-side and survives a different browser. The localStorage write stays as an
     * immediate cache for the first paint.
     *
     * FAILURE IS REPORTED, NOT SWALLOWED. If the POST fails, `ownerModeError` is set
     * and rendered - because silently losing the mode is precisely the bug being fixed,
     * and doing it quietly would be the same defect in new clothes.
     */
    const chosen = mode === 'owner' ? 'owner' : 'ai-ceo';
    setOwnerModeSaving(true);
    setOwnerModeError('');
    fetch('/api/owner-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ownerMode: chosen }),
    })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) throw new Error(json?.error || `HTTP ${res.status}`);
        setOwnerMode(chosen);
      })
      .catch((e) => {
        setOwnerModeError(`Mode not saved on the server: ${String(e?.message || e).slice(0, 160)}`);
      })
      .finally(() => setOwnerModeSaving(false));
  };

  useEffect(() => {
    const isTyping = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setActiveTab('genie');
        return;
      }
      if (isTyping() || e.altKey || e.shiftKey) return;
      const tabs = activeSection.tabs;
      if (!tabs.length) return;
      const idx = tabs.findIndex((t) => t.id === activeTab);
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const next = tabs[(idx + 1) % tabs.length];
        if (next) setActiveTab(next.id);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
        if (prev) setActiveTab(prev.id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, activeSection, setActiveTab]);

  useEffect(() => {
    if (typeof document !== 'undefined' && activeTabMeta?.name) {
      document.title = `${activeTabMeta.name} · PCTG Marketing & Operations Suite`;
    }
  }, [activeTabMeta]);

  return (
    <div className="flex h-screen bg-[var(--pctg-bg)] text-[var(--pctg-text)] font-sans">
      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />

        <main className="flex min-h-0 flex-1 flex-col bg-[var(--pctg-bg)]">
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {children}
          </div>
        </main>
      </div>

      {showOnboarding && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-2xl rounded-3xl border border-[var(--pctg-border)] bg-[var(--pctg-surface)] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-500">Welcome</p>
                <h3 className="mt-2 text-2xl font-bold text-[var(--pctg-text)]">Set up your AI business operator</h3>
              </div>
              <button onClick={() => completeOnboarding('owner')} className="text-sm text-[var(--pctg-text-muted)] hover:text-[var(--pctg-text)]">Skip</button>
            </div>

            <div className="mt-5 grid md:grid-cols-2 gap-3">
              <button onClick={() => completeOnboarding('ai-ceo')} className="rounded-2xl border border-[var(--pctg-primary)]/40 bg-[var(--pctg-primary)]/5 p-4 text-left transition hover:border-[var(--pctg-primary)]">
                <div className="text-sm font-semibold text-[var(--pctg-text)]">AI CEO mode</div>
                <p className="mt-2 text-sm text-[var(--pctg-text-muted)]">Let your Genie act as your chief executive across operations, sales, finance, and marketing. It will prioritise missed tasks and next actions automatically.</p>
              </button>
              <button onClick={() => completeOnboarding('owner')} className="rounded-2xl border border-[var(--pctg-border)] bg-[var(--pctg-surface)] p-4 text-left transition hover:border-[var(--pctg-text-muted)]">
                <div className="text-sm font-semibold text-[var(--pctg-text)]">Owner mode</div>
                <p className="mt-2 text-sm text-[var(--pctg-text-muted)]">Stay hands-on and use the app as a guided operating dashboard. The Genie still advises, but you keep direct control.</p>
              </button>
            </div>

            {/*
              WHAT EACH MODE DOES, stated on the choice itself. Measured 2026-10-09:
              the choice used to be written to localStorage and read nowhere, so both
              buttons did the same thing. It is now server-side in settings.json.

              The publish gate is deliberately called out here. Exactly one of the 23
              workforce jobs carries needsBoss - auto-campaign, the ComfyUI image/video
              post lane - and it stays gated in BOTH modes, because the generated images
              were poor quality and the Boss attaches his own. Creator reposts, lead
              outreach, lead staging and job assignment are autonomous already. A mode
              switch that quietly widened autonomous publishing would be a far more
              dangerous control than the one it replaced, so it does not exist.
            */}
            <p className="mt-3 text-[11px] leading-relaxed text-[var(--pctg-text-muted)]">
              Either way, anything generated with AI images waits for you to attach the picture
              before it can go out. Creator reposts, lead outreach and job assignment run
              without asking.
            </p>

            {ownerModeSaving && (
              <p className="mt-3 text-[11px] text-cyan-400">Saving mode…</p>
            )}
            {ownerModeError && (
              <p className="mt-3 text-[11px] text-rose-300">{ownerModeError}</p>
            )}

            <div className="mt-5 rounded-2xl border border-[var(--pctg-border)] bg-[var(--pctg-surface)] p-4">
              <div className="text-[11px] uppercase tracking-[0.18em] text-[var(--pctg-text-muted)]">Quick start</div>
              <ul className="mt-3 space-y-2 text-sm text-[var(--pctg-text)]">
                <li>• Review the AI CEO brief on the Home tab</li>
                <li>• Check what needs attention next</li>
                <li>• Launch a campaign, review CRM, or build a plan</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ---- Settings panel ---- */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/60" onClick={() => setSettingsOpen(false)} />
          <PCard className="absolute right-0 top-0 h-full w-96 p-6 overflow-y-auto shadow-2xl rounded-none border-y-0 border-r-0">
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-semibold text-lg flex items-center gap-2"><Settings className="w-5 h-5 text-[var(--pctg-primary)]" /> Settings</h3>
              <button onClick={() => setSettingsOpen(false)} className="text-[var(--pctg-text-muted)] hover:text-[var(--pctg-text)]"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-4 text-sm">
              <div>
                <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Default language</label>
                <select value={settings.language || 'en-GB'} onChange={(e) => saveSettings({ language: e.target.value })} className="w-full bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                  <option value="en-GB">English (UK)</option>
                  <option value="en-US">English (US)</option>
                </select>
                <p className="text-xs text-slate-500 mt-1">Language used for Genie output, copy and the default TTS voice (English (UK) = British voices like Emma).</p>
              </div>
              <SettingsField label="Ollama model" value={settings.ollamaModel} onChange={(v) => saveSettings({ ollamaModel: v })} hint="ollama pull <model>" />
              <SettingsField label="Image checkpoint" value={settings.imageCkpt} onChange={(v) => saveSettings({ imageCkpt: v })} hint="ComfyUI /models/checkpoints/" />
              <SettingsField label="Video checkpoint" value={settings.videoCkpt} onChange={(v) => saveSettings({ videoCkpt: v })} />
              <SettingsField label="Audio checkpoint" value={settings.audioCkpt} onChange={(v) => saveSettings({ audioCkpt: v })} />
              <SettingsField label="PC Builder URL (embedded)" value={settings.pcBuilderUrl} onChange={(v) => saveSettings({ pcBuilderUrl: v })} />
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <span className="text-xs text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Bot className="w-3.5 h-3.5" /> Genie AI provider</span>
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Provider</label>
                  <select value={settings.llmProvider || 'ollama'} onChange={(e) => setSettings((p) => ({ ...p, llmProvider: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                    <option value="ollama">Local Ollama — free, private</option>
                    <option value="openai">Cloud API — OpenAI-compatible</option>
                    <option value="gemini">Google Gemini — free tier</option>
                  </select>
                </div>
                {(settings.llmProvider || 'ollama') === 'ollama' && (
                  <div className="text-xs text-slate-500">Runs on this PC — no API key needed.</div>
                )}
                {(settings.llmProvider || 'ollama') === 'openai' && (
                  <>
                    <SettingsField label="Cloud API URL" value={settings.cloudUrl} onChange={(v) => setSettings((p) => ({ ...p, cloudUrl: v }))} hint="OpenAI-compatible chat completions endpoint (optional)" />
                    <SettingsField label="Cloud model" value={settings.cloudModel} onChange={(v) => setSettings((p) => ({ ...p, cloudModel: v }))} />
                    <div>
                      <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Cloud API key</label>
                      <input type="password" placeholder={backend.cloudApiKeyMasked || 'e.g. sk-…'} onChange={(e) => setSettings((p) => ({ ...p, cloudApiKey: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                      <p className="text-xs text-slate-500 mt-1">Works with Groq, Mistral, NVIDIA NIM, Cerebras, OpenRouter, GitHub Models, etc. Falls back to Ollama if this fails.</p>
                    </div>
                  </>
                )}
                {(settings.llmProvider || 'ollama') === 'gemini' && (
                  <>
                    <SettingsField label="Gemini model" value={settings.geminiModel} onChange={(v) => setSettings((p) => ({ ...p, geminiModel: v }))} hint="e.g. gemini-3.6-flash" />
                    <div>
                      <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Gemini API key</label>
                      <input type="password" placeholder={backend.geminiApiKeyMasked || 'AIza…'} onChange={(e) => setSettings((p) => ({ ...p, geminiApiKey: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                      <p className="text-xs text-slate-500 mt-1">Get a free key at aistudio.google.com/apikey. Falls back to Ollama if this fails.</p>
                    </div>
                  </>
                )}
              </div>
              <div>
                <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Photoroom API key</label>
                <input type="password" placeholder={backend.photoroomApiKeyMasked || 'sk_…'} onChange={(e) => setSettings((p) => ({ ...p, photoroomApiKey: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                <p className="text-xs text-slate-500 mt-1">{backend.photoroom ? 'Configured ✓' : 'Enables accurate build mockups (background removal).'}</p>
              </div>
              <div>
                <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Google Trends API key (recommended)</label>
                <input type="password" placeholder={backend.trendsApiKeyMasked || 'Optional — tre…'} onChange={(e) => setSettings((p) => ({ ...p, trendsApiKey: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                <p className="text-xs text-slate-500 mt-1">Google blocks unofficial Trends scrapes (429s). Get a free 100-req/month key at trendsmcp.ai (no card) for reliable Market trend charts. Leave blank to use the built-in scraper.</p>
              </div>
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <span className="text-xs text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Volume2 className="w-3.5 h-3.5" /> Genie voice</span>
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Provider</label>
                  <select value={settings.ttsProvider || 'kokoro'} onChange={(e) => setSettings((p) => ({ ...p, ttsProvider: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                    <option value="kokoro">Kokoro — local, free</option>
                    <option value="fish">Fish Audio S2-pro — API</option>
                  </select>
                </div>
                {(settings.ttsProvider || 'kokoro') === 'kokoro' && (
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Kokoro voice</label>
                    <select value={settings.kokoroVoice || 'bm_daniel'} onChange={(e) => setSettings((p) => ({ ...p, kokoroVoice: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                      {KOKORO_VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                    </select>
                    <p className="text-xs text-slate-500 mt-1">Runs on this PC — no API key needed.</p>
                  </div>
                )}
                {(settings.ttsProvider || 'kokoro') === 'fish' && (
                  <>
                    <div>
                      <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Fish Audio API key</label>
                      <input type="password" placeholder={backend.fishApiKeyMasked || 'fs_…'} onChange={(e) => setSettings((p) => ({ ...p, fishApiKey: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                      <p className="text-xs text-slate-500 mt-1">{backend.fish ? 'Configured ✓' : 'Get a free key at fish.audio/app/api-keys'}</p>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Voice (reference ID)</label>
                      <input type="text" value={settings.fishVoice || ''} onChange={(e) => setSettings((p) => ({ ...p, fishVoice: e.target.value }))} placeholder="e.g. 9a9cf47702da476aa4629e2506d4a857" className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                      <p className="text-xs text-slate-500 mt-1">Copy the id from any voice page on fish.audio.</p>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Model</label>
                      <select value={settings.fishModel || 's2-pro'} onChange={(e) => setSettings((p) => ({ ...p, fishModel: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                        <option value="s2-pro">s2-pro</option>
                        <option value="s2.1-pro">s2.1-pro</option>
                        <option value="s2.1-pro-free">s2.1-pro-free (free)</option>
                      </select>
                    </div>
                  </>
                )}
                <div>
                  <button onClick={() => sampleGenieVoice(settings.ttsProvider || 'kokoro')} disabled={samplingVoice} className="w-full py-2 rounded-lg border border-[var(--pctg-primary)]/40 text-[var(--pctg-primary)] hover:bg-[var(--pctg-primary)]/10 text-sm font-medium disabled:opacity-50">
                    {samplingVoice ? 'Synthesising…' : 'Test voice'}
                  </button>
                  {sampleError && <p className="text-xs text-rose-400 mt-1">{sampleError}</p>}
                </div>
                <button onClick={applyVoiceSettings} disabled={applyingVoice} className="w-full py-2 rounded-lg bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-sm font-medium disabled:opacity-50">
                  {applyingVoice ? <Loader2 className="w-4 h-4 animate-spin inline mr-1.5" /> : <Check className="w-4 h-4 inline mr-1.5" />} Apply as default voice
                </button>
                <p className="text-[11px] text-slate-500">Sets this voice as the default for the Marketing Master, advert voiceovers and Audio Studio narration.</p>
              </div>
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <span className="text-xs text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Globe className="w-3.5 h-3.5" /> Public access</span>
                <div className="flex items-center gap-2 text-xs">
                  <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${authEnabled ? 'bg-amber-500/10 border-amber-500/40 text-amber-300' : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'}`}>
                    <Lock className="w-3 h-3" /> {authEnabled ? 'Password protected' : 'Open — no login'}
                  </span>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Studio password (AUTH_PASSWORD)</label>
                  <input type="password" placeholder={authEnabled ? '••••••••' : 'Set a password to require login'} onChange={(e) => setSettings((p) => ({ ...p, authPassword: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  <p className="text-xs text-slate-500 mt-1">Leaving it blank keeps the studio open. Takes effect after a restart.</p>
                </div>
                {lanUrl && (
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Share on your network</label>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 bg-[var(--pctg-surface)] border border-[var(--pctg-border)] rounded-md px-2 py-1.5 text-[11px] text-emerald-300 truncate">{lanUrl}</code>
                      <button onClick={() => copyText('lan-url', lanUrl)} className="px-2 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md text-xs">
                        {copiedId === 'lan-url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">Other devices on your Wi-Fi can open this URL and sign in with the password.</p>
                  </div>
                )}
              </div>
              <div className="border-t border-slate-800 pt-4 space-y-4">
                <span className="text-xs text-slate-500 uppercase tracking-wider">Social media</span>
                <SettingsField label="Facebook Page ID" value={settings.fbPageId} onChange={(v) => saveSettings({ fbPageId: v })} hint="Graph API page id (e.g. your page's numeric id)" />
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Facebook Page token</label>
                  <input type="password" placeholder={backend.fbPageTokenMasked || 'EAAG…'} onChange={(e) => setSettings((p) => ({ ...p, fbPageToken: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  <p className="text-xs text-slate-500 mt-1">{backend.fbPageTokenMasked ? 'Configured ✓' : 'Needed to post to your Page and read groups.'}</p>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Facebook user token</label>
                  <input type="password" placeholder={backend.fbUserToken ? 'Configured ✓' : 'EAA…'} onChange={(e) => setSettings((p) => ({ ...p, fbUserToken: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  <p className="text-xs text-slate-500 mt-1">Used for Facebook group search + group posts.</p>
                </div>
                <SettingsField label="Instagram account ID" value={settings.instagramAccountId} onChange={(v) => saveSettings({ instagramAccountId: v })} hint="Instagram Business account id (linked to your Page)" />
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Instagram token</label>
                  <input type="password" placeholder={backend.instagramTokenMasked || 'EAAG…'} onChange={(e) => setSettings((p) => ({ ...p, instagramToken: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">WhatsApp Business API token</label>
                  <input type="password" placeholder={backend.waTokenMasked || 'Optional — falls back to Facebook token'} onChange={(e) => setSettings((p) => ({ ...p, waToken: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  <p className="text-xs text-slate-500 mt-1">Optional. Uses the same Meta token as Facebook/Instagram when blank. Meta Business Suite → WhatsApp → API setup for a dedicated system user token.</p>
                </div>
                <SettingsField label="WhatsApp phone number ID" value={settings.waPhoneNumberId || ''} onChange={(v) => saveSettings({ waPhoneNumberId: v })} hint="Meta Business → WhatsApp → API setup → Phone number ID" />
                <SettingsField label="WhatsApp business account ID" value={settings.waBusinessAccountId || ''} onChange={(v) => saveSettings({ waBusinessAccountId: v })} hint="WABA ID — needed for message templates" />
                <p className="text-xs text-slate-500">Messenger uses your Facebook Page token (from the OAuth Connect button) — no separate token needed.</p>
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">X (Twitter) API token</label>
                  <input type="password" placeholder={backend.xToken ? 'Configured ✓' : 'Bearer token…'} onChange={(e) => setSettings((p) => ({ ...p, xToken: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                </div>
                <SettingsField label="X username" value={settings.xUsername || backend.xUsername} onChange={(v) => saveSettings({ xUsername: v })} hint="e.g. simonfitzner (from x.com/simonfitzner)" />
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">YouTube API key</label>
                  <input type="password" placeholder={backend.youtubeApiKeyMasked || 'AIza…'} onChange={(e) => setSettings((p) => ({ ...p, youtubeApiKey: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                </div>
                <SettingsField label="YouTube channel ID" value={settings.youtubeChannelId || backend.youtubeChannelId} onChange={(v) => saveSettings({ youtubeChannelId: v })} hint="from your channel URL /channel/xxxx" />
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">LinkedIn API token</label>
                  <input type="password" placeholder={backend.linkedinToken ? 'Configured ✓' : 'AQV…'} onChange={(e) => setSettings((p) => ({ ...p, linkedinToken: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                </div>
                <SettingsField label="LinkedIn author URN" value={settings.linkedinAuthor} onChange={(v) => saveSettings({ linkedinAuthor: v })} hint="urn:li:person:xxxx or urn:li:organization:xxxx" />
                <p className="text-xs text-slate-500 bg-slate-800/60 border border-slate-700 rounded-md px-3 py-2 -mt-2">
                  <strong className="text-slate-300">You do not need the author URN for one-click login.</strong> It is only
                  needed for the manual token above. On the OAuth path the author URN is read from your own
                  <span className="font-mono text-[#8ecbff]"> /v2/userinfo </span> response at the code exchange, so it is
                  filled in automatically.
                </p>
                <div className="border-t border-slate-800 pt-4 space-y-4">
                  <span className="text-xs text-slate-500 uppercase tracking-wider">One-click login (OAuth)</span>
                  <p className="text-xs text-slate-500">Add app credentials below, then use the Connect buttons on the Social tab to log in without pasting tokens. Manual tokens above still work as a fallback.</p>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Facebook App ID</label>
                    <input value={settings.facebookAppId || ''} onChange={(e) => saveSettings({ facebookAppId: e.target.value })} placeholder="developers.facebook.com → App ID" className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Facebook App Secret</label>
                    <input type="password" value={settings.facebookAppSecret || ''} onChange={(e) => saveSettings({ facebookAppSecret: e.target.value })} placeholder={backend.socialAuth?.appConfigured?.facebook ? 'Configured ✓' : 'App secret…'} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                    <p className="text-xs text-slate-500 mt-1">FB App → Settings → Advanced. Add this redirect URI to Valid OAuth Redirect URIs: <span className="font-mono text-[#8ecbff]">{backend.socialAuth?.redirectUris?.facebook}</span>. This flow also picks up your linked Instagram business account.</p>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">X Client ID</label>
                    <input value={settings.xClientId || ''} onChange={(e) => saveSettings({ xClientId: e.target.value })} placeholder="developer.twitter.com → your app → Keys and tokens" className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">X Client Secret</label>
                    <input type="password" value={settings.xClientSecret || ''} onChange={(e) => saveSettings({ xClientSecret: e.target.value })} placeholder={backend.socialAuth?.appConfigured?.x ? 'Configured ✓' : 'Client secret…'} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                    <p className="text-xs text-slate-500 mt-1">App must be type &quot;Web App, Automated App or Bot&quot;. Add this callback URL + enable OAuth 2.0: <span className="font-mono text-[#8ecbff]">{backend.socialAuth?.redirectUris?.x}</span></p>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">LinkedIn Client ID</label>
                    <input value={settings.linkedinClientId || ''} onChange={(e) => saveSettings({ linkedinClientId: e.target.value })} placeholder="linkedin.com/developers → App → Auth" className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">LinkedIn Client Secret</label>
                    <input type="password" value={settings.linkedinClientSecret || ''} onChange={(e) => saveSettings({ linkedinClientSecret: e.target.value })} placeholder={backend.socialAuth?.appConfigured?.linkedin ? 'Configured ✓' : 'Client secret…'} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                    <p className="text-xs text-slate-500 mt-1">Add this redirect URL to the app's Authorized redirect URLs: <span className="font-mono text-[#8ecbff]">{backend.socialAuth?.redirectUris?.linkedin}</span></p>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Reddit Client ID</label>
                    <input value={settings.redditClientId || ''} onChange={(e) => saveSettings({ redditClientId: e.target.value })} placeholder="reddit.com/prefs/apps → your app → client id" className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Reddit Client Secret</label>
                    <input type="password" value={settings.redditClientSecret || ''} onChange={(e) => saveSettings({ redditClientSecret: e.target.value })} placeholder={backend.socialAuth?.appConfigured?.reddit ? 'Configured ✓' : 'Client secret…'} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                    <p className="text-xs text-slate-500 mt-1">Create a <strong>web app</strong> at reddit.com/prefs/apps and set its redirect URI to exactly this (Reddit rejects it if a single character differs):</p>
                    <p className="text-xs font-mono text-[#8ecbff] mt-1 break-all bg-slate-900/60 border border-slate-700 rounded px-2 py-1.5 select-all">{backend.socialAuth?.redirectUris?.reddit}</p>
                    <p className="text-xs text-slate-500 mt-1">Copy the <strong>client ID shown just under the app name</strong> on that page — it is not the secret. Authorise while signed in as <span className="font-mono text-[#8ecbff]">PCTechGuyOnline</span>, or Reddit will link the wrong account.</p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs text-slate-500 bg-slate-800/60 border border-slate-700 rounded-md px-3 py-2">
                      <strong className="text-slate-300">No Reddit password is needed.</strong> We connect with
                      OAuth 2.0, so your account password and 2FA stay exactly as they are. Reddit only allows its
                      password grant for <em>script</em> apps and this is a web app, so there is deliberately no
                      field for it here. Hit <strong>Connect</strong> on the Reddit card above to authorise posting.
                    </p>
                    <p className="text-xs text-amber-400/90 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2 mt-2">
                      <strong>Seeing &ldquo;bad request &mdash; invalid redirect_uri parameter&rdquo;?</strong> That is
                      Reddit saying the redirect URI in your app settings does not <em>exactly</em> match the one
                      above. Copy it from this panel, paste it into the app settings, save, then Connect again. It is
                      a paste-and-save fix, not a code change.
                    </p>
                  </div>
                </div>
                <div className="border-t border-slate-800 pt-4 space-y-4">
                  <span className="text-xs text-slate-500 uppercase tracking-wider">LinkedIn (one-click login)</span>
                  <p className="text-xs text-slate-500">
                    Already configured on the server, so the Connect button on the Social tab just works. The only
                    thing that must match is the authorised redirect URL in your LinkedIn app
                    (<span className="text-slate-400">linkedin.com/developers/apps → your app → Auth → Authorised redirect URLs</span>).
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Set it to exactly this (LinkedIn rejects it if a single character differs):</p>
                  <p className="text-xs font-mono text-[#8ecbff] mt-1 break-all bg-slate-900/60 border border-slate-700 rounded px-2 py-1.5 select-all">{backend.socialAuth?.redirectUris?.linkedin}</p>
                  <p className="text-xs text-amber-400/90 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2 mt-1">
                    <strong>Seeing &ldquo;Bummer, something went wrong. The redirect_uri does not match the registered value&rdquo;?</strong>
                    That is LinkedIn saying the authorised redirect URL does not <em>exactly</em> match the one above.
                    Copy it from this panel, paste it into the app settings, save, then Connect again. Paste-and-save,
                    not a code change.
                  </p>
                </div>
              </div>
              <div className="border-t border-slate-800 pt-4 space-y-4">
                <span className="text-xs text-slate-500 uppercase tracking-wider">Google (SEO &amp; Analytics)</span>
                <div>
                  <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Service account JSON</label>
                  <textarea value={settings.googleServiceJson} onChange={(e) => setSettings((p) => ({ ...p, googleServiceJson: e.target.value }))} rows={4} placeholder='Paste the full JSON from your Google Cloud service-account key (contains client_email + private_key)' className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  <p className="text-xs text-slate-500 mt-1">{backend.google ? 'Configured ✓' : 'Google Cloud Console → Service Accounts → create a key, then share read access to Search Console + Analytics.'}</p>
                </div>
                <SettingsField label="Search Console property" value={settings.gscProperty} onChange={(v) => saveSettings({ gscProperty: v })} hint="e.g. sc-domain:pctechguyonline.com" />
                <SettingsField label="GA4 property ID" value={settings.ga4PropertyId} onChange={(v) => saveSettings({ ga4PropertyId: v })} hint="Admin → Property settings → Property ID (numeric). Your measurement ID G-9TEJQMGX7C maps to property 13598948158 if that is the Admin property ID." />
                <div className="border-t border-slate-800 pt-4 space-y-4">
                  <span className="text-xs text-slate-500 uppercase tracking-wider">Google OAuth (alternative to service account)</span>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">OAuth client ID</label>
                    <input value={settings.googleClientId} onChange={(e) => setSettings((p) => ({ ...p, googleClientId: e.target.value }))} placeholder="….apps.googleusercontent.com" className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">OAuth client secret</label>
                    <input type="password" value={settings.googleClientSecret || ''} onChange={(e) => setSettings((p) => ({ ...p, googleClientSecret: e.target.value }))} placeholder={backend.googleClientSecret ? 'Configured ✓' : 'GOCSPX-…'} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
                    <p className="text-xs text-slate-500 mt-1">On the Credentials page, click your web client → add this redirect URI: <span className="font-mono text-[#8ecbff]">http://localhost:3000/api/google/callback</span>. Then use "Connect with Google" on the SEO tab.</p>
                  </div>
                </div>
              </div>
              <button onClick={async () => {
                const res = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
                const cfg = await (await fetch('/api/config')).json();
                setBackend(cfg);
                setSettingsVersion((v) => v + 1);
                if (res.ok) setSettingsOpen(false);
              }} className="w-full py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg font-medium text-sm">Save settings</button>
              <p className="text-xs text-slate-500">Values apply immediately — no restart needed. Server-side values are also written to <span className="font-mono text-slate-300">.env.local</span>.</p>
            </div>
          </PCard>
        </div>
      )}

      {/* ---- Toast overlay ---- */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-[60] space-y-2 w-72">
          {toasts.map((t) => (
            <div key={t.id} className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs shadow-2xl backdrop-blur ${t.kind === 'error' ? 'bg-rose-950/80 border-rose-500/40 text-rose-200' : t.kind === 'success' ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-200' : 'bg-slate-900/90 border-slate-600/50 text-slate-200'}`}>
              <CircleDot className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function StudioShell({ children }) {
  return (
    <StudioProvider>
      <ShellContent>{children}</ShellContent>
    </StudioProvider>
  );
}
