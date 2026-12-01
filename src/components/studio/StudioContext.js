'use client';

import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {takeCatalogueHandoff} from '@/lib/catalogueHandoff';
import {
  Megaphone, FileText, Cpu, Image as ImageIcon, Video, Music, Braces, Boxes,
  Wand2, Share2, Rss, TrendingUp, BarChart3, Truck, LayoutDashboard, Activity,
  Brain, PoundSterling, LayoutTemplate, Star, CalendarDays, Users, Home,
  MessageCircle, Scissors, Workflow, Bot, ScrollText, Settings, Crown, MonitorPlay, Server,
} from 'lucide-react';
import {
  TABS, TAB_GROUPS, TAB_GROUP_BY_ID, VIDEO_PRESETS,
  SAMPLE_WORKFLOW, KOKORO_VOICES,
  estimateVideoMb,
} from './constants';

const StudioContext = createContext(null);

let moduleStopSpeech = null;

const ICON_MAP = {
  MessageCircle, Home, LayoutDashboard, Activity, Brain, Megaphone, FileText, Cpu,
  Wand2, ImageIcon: ImageIcon, Scissors, Video, Music, Braces, Share2, Rss,
  TrendingUp, Users, BarChart3, Truck, PoundSterling, LayoutTemplate, Star,
  CalendarDays, Boxes, Workflow, Bot, ScrollText, Settings, Crown, MonitorPlay, Server,
};

export function StudioProvider({ children }) {
  const router = useRouter();
  // usePathname(), NOT useParams().
  //
  // The studio chrome (this provider, the sidebar and the top bar) now lives in
  // app/[tab]/layout.js so it survives tab navigation instead of remounting and
  // re-polling health/social on every click. The shipped Next docs are explicit
  // about the cost: "On navigation, layouts preserve state, remain interactive,
  // and do not rerender." useParams() would therefore stay pinned to whatever
  // tab was loaded first, freezing the header title, the arrow-key tab switching
  // and the openOwnerPortal guard. usePathname() is a live subscription: it
  // returns the current path on every navigation and re-renders its consumer.
  const pathname = usePathname();
  const rawTab = typeof pathname === 'string' ? pathname.split('/').filter(Boolean).pop() : 'home';
  const activeTab = TABS.some((t) => t.id === rawTab) ? rawTab : 'home';
  const setActiveTab = useCallback((id) => { if (id && id !== activeTab) router.push(`/${id}`); }, [activeTab, router]);

  // ---- Owner Portal deep-link + manual-actions badge (shared by TopBar + Sidebar) ----
  const [manualCount, setManualCount] = useState(0);
  const [ownerFocus, setOwnerFocus] = useState(null);

  const openOwnerPortal = useCallback((focus = 'manual-actions') => {
    setOwnerFocus(focus);
    if (activeTab !== 'owner') router.push('/owner');
  }, [activeTab, router]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const res = await fetch('/api/owner-portal');
        const json = await res.json().catch(() => ({}));
        if (!mounted) return;
        setManualCount(Array.isArray(json?.manualActions) ? json.manualActions.length : 0);
      } catch {}
    };
    load();
    const t = setInterval(load, 30000);
    return () => { mounted = false; clearInterval(t); };
  }, []);

  useEffect(() => {
    if (typeof rawTab === 'string' && !TABS.some((t) => t.id === rawTab)) router.replace('/home');
  }, [rawTab, router]);

  const [health, setHealth] = useState({ ollama: null, comfy: null });
  const [backend, setBackend] = useState({ comfyUrl: '', ollamaUrl: '', pcBuilderUrl: '' });
  const [settings, setSettings] = useState({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);
  const [socialStatus, setSocialStatus] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [socialPrefill, setSocialPrefill] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [lanUrl, setLanUrl] = useState('');
  const [lastRefreshed, setLastRefreshed] = useState(null);

  // Genie executive chat
  const [genieMessages, setGenieMessages] = useState([
    { role: 'assistant', content: "Hi, Boss. I'm Genie, your AI chief executive. Give me an outcome and I'll check the current state, do the work through the right tools or workforce, and verify what actually got done." },
  ]);
  const [genieBusy, setGenieBusy] = useState(false);
  const genieAbortRef = useRef(null);

  const pushToast = useCallback((message, kind = 'info') => {
    const id = 'toast-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  const toastRef = useRef(pushToast);
  toastRef.current = pushToast;

  // generic studio tabs share prompt + runs
  const [prompt, setPrompt] = useState('');
  const [runs, setRuns] = useState([]);
  const lastDoneRunId = runs.reduce((acc, r) => (r.status === 'done' ? r.id : acc), '');
  const [imageOpts, setImageOpts] = useState({ provider: 'grok', preset: 'flux', size: '1024x1024', steps: 4 });
  const [videoOpts, setVideoOpts] = useState({ preset: 'custom', resolution: '832x480', fps: 16, length: 5 });
  const videoPreset = VIDEO_PRESETS.find((p) => p.id === videoOpts.preset) || VIDEO_PRESETS[0];
  const videoMaxLen = Math.min(10, videoPreset.maxSec || 10);
  const videoEstMb = estimateVideoMb(videoOpts.resolution, videoOpts.fps, Number(videoOpts.length) || 0);
  const videoOverLimit = videoPreset.maxMb < Infinity && videoEstMb > videoPreset.maxMb;
  const selectVideoPreset = (id) => {
    const p = VIDEO_PRESETS.find((x) => x.id === id) || VIDEO_PRESETS[0];
    setVideoOpts((o) => ({
      preset: id,
      resolution: p.res.includes(o.resolution) ? o.resolution : (p.defaultRes || o.resolution),
      fps: p.fps.includes(o.fps) ? o.fps : (p.defaultFps ?? 16),
      length: Math.min(Number(o.length) || 5, Math.min(10, p.maxSec || 10)),
    }));
  };
  const [audioOpts, setAudioOpts] = useState({ mode: 'tts', voice: 'bm_daniel', duration: 8 });
  const [posterOpts, setPosterOpts] = useState({ text: '', color: '#ffffff', fontSize: 5, position: 'bottom', size: '1024x1024' });
  const [workflowJson, setWorkflowJson] = useState(SAMPLE_WORKFLOW);
  const [injectCustom, setInjectCustom] = useState(true);
  const [studioRefImage, setStudioRefImage] = useState(null);
  const [studioRefUploading, setStudioRefUploading] = useState(false);

  // image editor state
  const [editorImage, setEditorImage] = useState(null);
  const [editorUploading, setEditorUploading] = useState(false);
  const [editorMode, setEditorMode] = useState('remove-bg');
  const [editorPrompt, setEditorPrompt] = useState('');
  const [editorBusy, setEditorBusy] = useState(false);
  const [editorResult, setEditorResult] = useState(null);
  const [editorError, setEditorError] = useState('');

  useEffect(() => {
    if (settings.kokoroVoice) setAudioOpts((o) => ({ ...o, voice: settings.kokoroVoice }));
  }, [settings.kokoroVoice]);
  const [historyOpen, setHistoryOpen] = useState(false);

  // advert studio
  const [advert, setAdvert] = useState({ form: { mode: 'quick', storyboard: '', sceneImages: [], prompt: '', script: '', autoScript: true, music: true, musicPrompt: '', size: '832x480', length: 33, seconds: 1.4, fps: 24, steps: 25, voice: 'bm_daniel', videoModel: 'wan2.1_t2v_1.3B_bf16.safetensors', musicModel: 'ace_step_v1_3.5b.safetensors', maxFileSizeMb: 0, referenceImage: null }, job: null });
  const advertPollRef = useRef(null);

  // marketing suite
  const [marketKind, setMarketKind] = useState('ad');
  const [market, setMarket] = useState({ prompt: '', status: 'idle', text: '', seo: null, error: '' });

  // hub
  const [hub, setHub] = useState({ status: 'idle', data: null, error: '' });
  const hubRequest = useRef({ id: 0, refreshing: false });
  const loadHub = useCallback(async (force = false) => {
    if (hubRequest.current.refreshing) return;
    const id = ++hubRequest.current.id;
    hubRequest.current.refreshing = force === true;
    setHub((s) => ({ ...s, status: 'running', error: '' }));
    try {
      const response = await fetch(force === true ? '/api/dashboard?refresh=1' : '/api/dashboard');
      if (!response.ok) throw new Error('Dashboard returned HTTP ' + response.status);
      const data = await response.json();
      if (hubRequest.current.id !== id) return;
      setHub({ status: 'done', data, error: '' });
      setLastRefreshed(Date.now());
    } catch (err) {
      if (hubRequest.current.id === id) setHub((s) => ({ ...s, status: 'error', error: String(err?.message || err) }));
    } finally {
      if (hubRequest.current.id === id) hubRequest.current.refreshing = false;
    }
  }, []);
  useEffect(() => { if (activeTab === 'hub' || activeTab === 'home') loadHub(); }, [activeTab, loadHub]);

  useEffect(() => {
    if (activeTab !== 'hub' && activeTab !== 'home') return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadHub(); }, 30000);
    return () => clearInterval(t);
  }, [activeTab, loadHub]);

  const notifiedRuns = useRef({});
  useEffect(() => {
    for (const r of runs) {
      if (notifiedRuns.current[r.id]) continue;
      if (r.status === 'done') { notifiedRuns.current[r.id] = true; toastRef.current(`${r.mode || 'Job'} finished`, 'success'); }
      else if (r.status === 'error') { notifiedRuns.current[r.id] = true; toastRef.current(`${r.mode || 'Job'} failed`, 'error'); }
    }
  }, [runs]);

  // build studio
  const [builds, setBuilds] = useState([]);
  const [activeBuild, setActiveBuild] = useState(null);
  const [buildMarket, setBuildMarket] = useState({ status: 'idle', text: '', error: '' });

  // models
  const [models, setModels] = useState({ ollama: [], comfy: {}, voices: [] });
  const [installs, setInstalls] = useState([]);
  const [installForm, setInstallForm] = useState({ ollama: '' });

  const clientIdRef = useRef(typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'aigen-' + Math.random().toString(36).slice(2));
  const wsRef = useRef(null);
  const pollersRef = useRef({});
  const attemptsRef = useRef({});
  const mountedRef = useRef(true);
  const savedComfyRef = useRef(new Set());

  const persistRunFile = useCallback(async (pid, f) => {
    if (!f?.filename) return;
    const key = `${pid}|${f.filename}|${f.subfolder || ''}`;
    if (savedComfyRef.current.has(key)) return;
    savedComfyRef.current.add(key);
    try {
      await fetch('/api/generated/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output' }) });
    } catch {}
  }, []);

  const updateRun = useCallback((id, patch) => setRuns((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r))), []);

  const runFinalizeRef = useRef({});
  const finalizeVideoFile = useCallback(async (runId, fin, files) => {
    const f = (files || []).find((x) => x.kind === 'video') || files?.[0];
    if (!f?.filename) { delete runFinalizeRef.current[runId]; return; }
    try {
      const res = await fetch('/api/video/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output', fps: fin.fps, length: fin.length, prompt: fin.prompt }),
      });
      const d = await res.json().catch(() => ({}));
      if (d.error) { updateRun(runId, { status: 'done' }); toastRef.current?.('Video finalize failed: ' + d.error, 'error'); return; }
      updateRun(runId, { status: 'done', files: [{ url: d.url, filename: d.filename, name: d.filename, kind: 'video', size: d.size }] });
    } catch (err) {
      updateRun(runId, { status: 'done' });
      toastRef.current?.('Video finalize failed: ' + String(err?.message || err), 'error');
    } finally {
      delete runFinalizeRef.current[runId];
    }
  }, [updateRun]);

  const stopPoll = useCallback((pid) => {
    if (pollersRef.current[pid]) { clearInterval(pollersRef.current[pid]); delete pollersRef.current[pid]; }
    delete attemptsRef.current[pid];
  }, []);

  const pollOnce = useCallback(async (pid, runId) => {
    try {
      const res = await fetch(`/api/media-result?prompt_id=${encodeURIComponent(pid)}`);
      const data = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (data.transient) {
        attemptsRef.current[pid] = (attemptsRef.current[pid] || 0) + 1;
        if (attemptsRef.current[pid] > 90) { stopPoll(pid); updateRun(runId, { status: 'error', error: 'ComfyUI stopped responding during generation. Check the ComfyUI window.' }); }
        return;
      }
      const patch = {};
      if (data.error) { patch.error = data.error; patch.status = 'error'; }
      if (data.files && data.files.length) {
        patch.files = data.files; patch.status = 'done';
        data.files.forEach((f) => persistRunFile(pid, f));
        const ref = data.files.find((f) => f.kind === 'image');
        const buildId = runs.find((r) => r.id === runId)?.meta?.buildId;
        if (ref && buildId) {
          const build = builds.find((b) => b.id === buildId);
          if (build) {
            const referenceImage = `/api/asset?filename=${encodeURIComponent(ref.filename)}&subfolder=${encodeURIComponent(ref.subfolder || '')}&type=${encodeURIComponent(ref.type || 'output')}`;
            const parts = Object.values(build.selections || {}).flatMap((value) => (Array.isArray(value) ? value : value ? [value] : [])).map((item) => item?.name).filter(Boolean).join(', ');
            const referencePrompt = `${build.name || 'Custom PC'} product advert using the generated product image as the visual reference. Show the exact real components and specifications only: ${parts}.`;
            setStudioRefImage({ url: referenceImage, name: ref.filename, type: 'image/generated', buildId });
            setAdvert((prev) => ({
              ...prev,
              form: { ...prev.form, prompt: referencePrompt, referenceImage, referenceBuildId: buildId },
            }));
            toastRef.current?.('Builder mockup linked as the advert visual reference', 'success');
          }
        }
        const fin = runFinalizeRef.current[runId];
        if (fin) {
          patch.status = 'finalizing';
          finalizeVideoFile(runId, fin, data.files);
        }
      }
      if (data.done && !patch.files && !patch.status) patch.status = 'done';
      updateRun(runId, patch);
      if (data.done || data.error) stopPoll(pid);
    } catch {
      if (!mountedRef.current) return;
      attemptsRef.current[pid] = (attemptsRef.current[pid] || 0) + 1;
      if (attemptsRef.current[pid] > 90) { stopPoll(pid); updateRun(runId, { status: 'error', error: 'Lost connection to ComfyUI while waiting for results.' }); }
    }
  }, [stopPoll, updateRun, persistRunFile, finalizeVideoFile, runs, builds]);

  const startPoll = useCallback((pid, runId) => { stopPoll(pid); pollOnce(pid, runId); pollersRef.current[pid] = setInterval(() => pollOnce(pid, runId), 2000); }, [pollOnce, stopPoll]);

  const handleWSMessage = useCallback((msg) => {
    const { type, data } = msg || {};
    if (!data || !data.prompt_id) return;
    const pid = data.prompt_id;
    setRuns((prev) => prev.map((r) => {
      if (r.promptId !== pid) return r;
      if (type === 'executing') return { ...r, status: data.node === null ? 'finalizing' : 'running', node: data.node ?? r.node };
      if (type === 'progress') return { ...r, progress: data.max ? Math.round((data.value / data.max) * 100) : r.progress };
      if (type === 'execution_success') return { ...r, status: 'finalizing' };
      if (type === 'execution_error') { stopPoll(pid); return { ...r, status: 'error', error: data.exception_message || 'Workflow failed. Check the ComfyUI console.' }; }
      if (type === 'executed') { pollOnce(pid, r.id); return r; }
      return r;
    }));
  }, [pollOnce, stopPoll]);

  const checkHealth = useCallback(async () => {
    // Ask the SERVER, never the browser. This used to probe
    //   http://127.0.0.1:11434/api/tags and http://127.0.0.1:8188/system_stats
    // directly from React on a 30s interval. That is wrong twice over:
    //
    //   1. Cross-origin. A browser blocks a fetch to 127.0.0.1:8188 before it
    //      completes unless ComfyUI sends Access-Control-Allow-Origin, which it
    //      does not. The `catch { return null; }` swallowed the rejection, but a
    //      CORS-blocked fetch is logged by the BROWSER regardless of any catch -
    //      so the console filled with repeated "blocked by CORS policy" and
    //      "net::ERR_FAILED 403" lines that no amount of error handling could
    //      silence. Measured on the Boss's machine: a permanent, repeating error
    //      every 30s that looked like a product fault and was not one.
    //
    //   2. Even with CORS granted it would be uninformative. `mode:'no-cors'`
    //      is NOT a fix: it yields an opaque response whose `ok` is always false
    //      and whose status is unreadable, so a perfectly healthy ComfyUI would
    //      report as down. The browser genuinely cannot distinguish up from down
    //      here, so it must not be asked.
    //
    // The server CAN tell, and does it correctly: same-origin to /api/health,
    // and CONFIG resolves the host-aware address (host.docker.internal inside
    // Docker, 127.0.0.1 on a local dev machine). Verified 2026-10-06 from inside
    // aigen_app: 127.0.0.1:8188 -> fetch failed, host.docker.internal:8188 -> 200.
    //
    // One request instead of two, no CORS, no console noise.
    try {
      const d = await (await fetch('/api/health', { cache: 'no-store' })).json().catch(() => ({}));
      setHealth({ ollama: !!d.ollama, comfy: !!d.comfy });
    } catch {
      setHealth({ ollama: false, comfy: false });
    }
  }, []);

  const checkSocialStatus = useCallback(async () => {
    try { const d = await (await fetch('/api/social/status')).json().catch(() => ({})); setSocialStatus(d); }
    catch { setSocialStatus(null); }
  }, []);

  // --- Config + settings init ---
  useEffect(() => {
    mountedRef.current = true;
    (async () => {
      try {
        const cfg = await (await fetch('/api/config')).json().catch(() => ({}));
        setBackend(cfg);
        setAuthEnabled(!!cfg.authEnabled);
        setLanUrl(cfg.lanUrl || '');
        let saved = {};
        try { saved = JSON.parse(localStorage.getItem('aigen-settings') || '{}'); } catch {}
        // Migrate the old Flux default: if the saved image checkpoint is the
        // previous default model, adopt the server default (now RealVisXL).
        if (saved.imageCkpt === 'flux1-schnell-fp8.safetensors') delete saved.imageCkpt;
        setSettings({ ollamaModel: saved.ollamaModel ?? cfg.ollamaModel, llmProvider: saved.llmProvider ?? cfg.llmProvider ?? 'ollama', geminiModel: saved.geminiModel ?? cfg.geminiModel ?? 'gemini-3.6-flash', imageCkpt: saved.imageCkpt ?? cfg.imageCkpt, videoCkpt: saved.videoCkpt ?? cfg.videoCkpt, audioCkpt: saved.audioCkpt ?? cfg.audioCkpt, pcBuilderUrl: saved.pcBuilderUrl ?? cfg.pcBuilderUrl, cloudUrl: saved.cloudUrl ?? cfg.cloudUrl, cloudModel: saved.cloudModel ?? cfg.cloudModel, language: saved.language ?? cfg.language ?? 'en-GB', ttsProvider: saved.ttsProvider ?? cfg.ttsProvider ?? 'kokoro', kokoroVoice: saved.kokoroVoice ?? cfg.kokoroVoice ?? 'bm_daniel', fishVoice: saved.fishVoice ?? cfg.fishVoice ?? '', fishModel: saved.fishModel ?? cfg.fishModel ?? 's2-pro', fbPageId: saved.fbPageId ?? cfg.fbPageId, instagramAccountId: saved.instagramAccountId ?? cfg.instagramAccountId, waPhoneNumberId: saved.waPhoneNumberId ?? cfg.waPhoneNumberId ?? '', waBusinessAccountId: saved.waBusinessAccountId ?? cfg.waBusinessAccountId ?? '', facebookAppId: saved.facebookAppId ?? cfg.facebookAppId, facebookAppSecret: saved.facebookAppSecret ?? cfg.facebookAppSecret, xClientId: saved.xClientId ?? cfg.xClientId, xClientSecret: saved.xClientSecret ?? cfg.xClientSecret });
      } catch {}
      checkHealth();
      checkSocialStatus();
    })();
    const healthInterval = setInterval(checkHealth, 30000);
    const socialInterval = setInterval(checkSocialStatus, 30000);
    return () => { mountedRef.current = false; clearInterval(healthInterval); clearInterval(socialInterval); Object.values(pollersRef.current).forEach(clearInterval); };
  }, [checkHealth, checkSocialStatus]);

  // --- WebSocket (ComfyUI live progress) ---
  useEffect(() => {
    if (!backend.comfyUrl) return;
    let ws; let retryTimer; let closed = false; let attempts = 0;

    // Same reasoning as checkHealth: a container-aware address like
    // host.docker.internal is correct FOR THE SERVER and unusable FROM A BROWSER.
    // The browser cannot resolve it, so every attempt failed with
    // "WebSocket connection failed" - repeating three times per mount, forever,
    // for a live-progress indicator that is a nice-to-have.
    //
    // Proxying the socket through the app would fix reachability but is real
    // work for a cosmetic gain, so instead: detect an unroutable host and say so
    // rather than retrying into a permanent console error. The generation itself
    // is unaffected - it goes through the server.
    let host = '';
    try { host = new URL(String(backend.comfyUrl)).hostname; } catch { host = ''; }
    const browserCanReach = !host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
    if (!browserCanReach) {
      setWsConnected(false);
      console.info(
        `[studio] ComfyUI live progress disabled: ${host} is a server-side address, `
        + 'so the browser cannot open a WebSocket to it. Generation still works - it runs server-side.',
      );
      return undefined;
    }

    const connect = () => {
      // FIXED 2026-10-02. This was:
      //   backend.comfyUrl.replace(/^http/i, 'ws') + '/ws?...'
      // which turned http://host.docker.internal:8188 into ws://..., and the
      // browser refused it outright from an HTTPS page with:
      //   "Failed to construct 'WebSocket': An insecure WebSocket connection may
      //    not be initiated from a page loaded over HTTPS."
      //
      // The scheme has to follow the PAGE, not the backend URL. A page served
      // over https can only open wss://, and a page served over http can only
      // open ws:// - deriving it from comfyUrl guaranteed the mismatch the
      // moment the studio moved behind a tunnel.
      const wsProto = (typeof window !== 'undefined' && window.location.protocol === 'https:') ? 'wss:' : 'ws:';
      const base = String(backend.comfyUrl).replace(/^https?:\/\//i, `${wsProto}//`);
      const url = `${base}/ws?clientId=${clientIdRef.current}`;

      try {
        ws = new WebSocket(url);
      } catch {
        // Constructor throwing is not fatal - ComfyUI progress is a nice-to-have.
        return;
      }

      ws.onopen = () => { attempts = 0; setWsConnected(true); };
      ws.onmessage = (ev) => { try { handleWSMessage(JSON.parse(ev.data)); } catch {} };
      ws.onclose = () => {
        setWsConnected(false);
        if (closed) return;
        attempts += 1;
        // Back off, then stop. ComfyUI is a local service reached directly by
        // the browser, so when the studio is served through a tunnel there is
        // simply no route to it - and a 5s retry loop would hammer the console
        // forever with an error that can never resolve on its own.
        if (attempts <= 3) {
          retryTimer = setTimeout(connect, 5000 * attempts);
        } else {
          setWsConnected(false);
        }
      };
      ws.onerror = () => { try { ws.close(); } catch {} };
    };

    connect();
    return () => { closed = true; clearTimeout(retryTimer); if (ws) { try { ws.close(); } catch {} } };
  }, [backend.comfyUrl, handleWSMessage]);

  const saveSettings = (patch) => {
    setSettings((prev) => { const next = { ...prev, ...patch }; try { localStorage.setItem('aigen-settings', JSON.stringify(next)); } catch {} return next; });
  };

  const [samplingVoice, setSamplingVoice] = useState(false);
  const [sampleError, setSampleError] = useState('');
  const [applyingVoice, setApplyingVoice] = useState(false);
  const sampleAudioRef = useRef(null);

  const applyVoiceSettings = async () => {
    setApplyingVoice(true);
    const patch = {
      ttsProvider: settings.ttsProvider || 'kokoro',
      kokoroVoice: settings.kokoroVoice || 'bm_daniel',
      fishVoice: settings.fishVoice || '',
      fishModel: settings.fishModel || 's2-pro',
    };
    if (settings.fishApiKey) patch.fishApiKey = settings.fishApiKey;
    saveSettings(patch);
    try {
      const res = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      toastRef.current(res.ok ? 'Default voice applied' : 'Failed to save default voice', res.ok ? 'success' : 'error');
      if (res.ok) {
        const cfg = await (await fetch('/api/config')).json().catch(() => ({}));
        setBackend(cfg);
      }
    } catch {
      toastRef.current('Failed to save default voice', 'error');
    } finally {
      setApplyingVoice(false);
    }
  };

  const sampleGenieVoice = async (provider = 'kokoro') => {
    const text = "Hey there! I'm your Marketing Master. This is what I sound like.";
    const body = { text };
    if (provider === 'fish') {
      body.provider = 'fish';
      body.voice = settings.fishVoice || '';
      body.model = settings.fishModel || 's2-pro';
    } else {
      body.provider = 'kokoro';
      body.voice = settings.kokoroVoice || 'bm_daniel';
    }
    try { window.speechSynthesis?.cancel(); } catch {}
    try { moduleStopSpeech?.(); } catch {}
    const prev = sampleAudioRef.current;
    if (prev) {
      try { prev.pause(); prev.onended = null; prev.onerror = null; } catch {}
      sampleAudioRef.current = null;
    }
    setSamplingVoice(true);
    setSampleError('');
    try {
      const res = await fetch('/api/genie/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setSampleError(d.error || `TTS failed (${res.status})`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      sampleAudioRef.current = a;
      a.onended = () => { if (sampleAudioRef.current === a) sampleAudioRef.current = null; URL.revokeObjectURL(url); };
      a.onerror = () => { if (sampleAudioRef.current === a) sampleAudioRef.current = null; URL.revokeObjectURL(url); setSampleError('Playback failed'); };
      a.play().catch(() => { URL.revokeObjectURL(url); setSampleError('Playback failed'); });
    } catch (err) {
      setSampleError(String(err?.message || err));
    } finally {
      setSamplingVoice(false);
    }
  };

  const logout = async () => {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch {}
    router.replace('/login');
    router.refresh();
  };

  const ckptForMode = (mode) => (mode === 'image' || mode === 'poster' ? settings.imageCkpt : mode === 'video' ? settings.videoCkpt : settings.audioCkpt);

  const assetUrl = (f) => `/api/asset?filename=${encodeURIComponent(f.filename)}&subfolder=${encodeURIComponent(f.subfolder)}&type=${encodeURIComponent(f.type)}`;

  const copyText = async (id, text) => { try { await navigator.clipboard.writeText(text); setCopiedId(id); setTimeout(() => setCopiedId(null), 1500); } catch {} };

  const uploadStudioRef = async (file) => {
    setStudioRefUploading(true);
    try {
      const fd = new FormData();
      fd.append('files', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (data.files?.[0]?.url) setStudioRefImage({ url: data.files[0].url, name: data.files[0].name, type: data.files[0].type });
    } catch {} finally { setStudioRefUploading(false); }
  };

  const uploadEditorImage = async (file) => {
    setEditorUploading(true);
    setEditorResult(null);
    setEditorError('');
    try {
      const fd = new FormData();
      fd.append('files', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (data.files?.[0]?.url) setEditorImage({ url: data.files[0].url, name: data.files[0].name });
    } catch { setEditorError('Upload failed'); } finally { setEditorUploading(false); }
  };

  const processEditorImage = async () => {
    if (!editorImage?.url) return;
    setEditorBusy(true);
    setEditorResult(null);
    setEditorError('');
    try {
      const body = { op: editorMode, imageUrl: editorImage.url };
      if (editorMode !== 'remove-bg' && editorPrompt.trim()) body.prompt = editorPrompt.trim();
      const res = await fetch('/api/image-editor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (data.error) { setEditorError(data.error); return; }
      setEditorResult(data);
      toastRef.current('Image processed successfully', 'success');
    } catch (err) { setEditorError(String(err?.message || err)); } finally { setEditorBusy(false); }
  };

  const startComfyRun = async (opts) => {
    const mode = opts.mode || activeTab;
    const run = { id: 'run-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), mode, prompt: opts.prompt, status: 'queued', files: [], text: '', error: '', node: null, progress: 0, createdAt: Date.now(), meta: opts.meta };
    setRuns((prev) => [run, ...prev].slice(0, 30));
    if ((mode === 'video' || opts.body?.mode === 'video') && opts.body) {
      runFinalizeRef.current[run.id] = { fps: Number(opts.body.fps) || 16, length: Number(opts.body.length) || 5, prompt: opts.prompt || '' };
    }
    try {
      const res = await fetch('/api/generate-media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts.body) });
      const data = await res.json().catch(() => ({}));
      if (data.error) { delete runFinalizeRef.current[run.id]; updateRun(run.id, { status: 'error', error: data.error }); return run; }
      run.promptId = data.prompt_id;
      updateRun(run.id, { promptId: data.prompt_id, status: 'running' });
      startPoll(data.prompt_id, run.id);
    } catch (err) { delete runFinalizeRef.current[run.id]; updateRun(run.id, { status: 'error', error: String(err?.message || err) }); }
    return run;
  };

  const cancelRun = useCallback(async (run) => {
    if (run.status === 'running' && run.promptId) {
      updateRun(run.id, { status: 'cancelled' });
      stopPoll(run.promptId);
      try { await fetch('/api/comfy/interrupt', { method: 'POST' }); } catch {}
    } else if (run.status === 'queued' || run.status === 'running') {
      updateRun(run.id, { status: 'cancelled' });
    }
  }, [updateRun, stopPoll]);

  const handleStudioGenerate = (e) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    const mode = activeTab;
    const body = { prompt, mode, clientId: clientIdRef.current, ckpt: ckptForMode(mode) };
    if (studioRefImage) body.referenceImage = studioRefImage.url;
    if (mode === 'image') {
      const [w, h] = imageOpts.size.split('x').map(Number);
      Object.assign(body, { provider: imageOpts.provider || 'auto', preset: imageOpts.preset, steps: Number(imageOpts.steps), width: w, height: h });
    } else if (mode === 'poster') {
      const [w, h] = posterOpts.size.split('x').map(Number);
      Object.assign(body, { width: w, height: h, text: posterOpts.text || prompt, font_size: Number(posterOpts.fontSize), color: posterOpts.color, position: posterOpts.position, align: 'center' });
    } else if (mode === 'video') {
      const [w, h] = videoOpts.resolution.split('x').map(Number);
      Object.assign(body, { steps: 25, length: Number(videoOpts.length), fps: Number(videoOpts.fps), width: w, height: h });
    } else if (mode === 'audio') {
      if (audioOpts.mode === 'tts') { startTtsRun(); return; }
      Object.assign(body, { duration: Number(audioOpts.duration) });
    } else if (mode === 'custom') {
      Object.assign(body, { workflow: workflowJson, inject: injectCustom });
    }
    startComfyRun({ mode, prompt, body });
  };

  const startTtsRun = async () => {
    if (!prompt.trim()) return;
    const run = { id: 'run-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), mode: 'audio', prompt, status: 'running', files: [], text: '', error: '', node: null, progress: 0, createdAt: Date.now() };
    setRuns((prev) => [run, ...prev].slice(0, 30));
    try {
      const provider = settings.ttsProvider || 'kokoro';
      const body = { text: prompt, provider };
      if (provider === 'kokoro') body.voice = audioOpts.voice || settings.kokoroVoice || 'bm_daniel';
      else if (provider === 'fish') body.voice = settings.fishVoice || '';
      const res = await fetch('/api/generate-tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (data.error) { updateRun(run.id, { status: 'error', error: data.error }); return; }
      updateRun(run.id, { status: 'done', files: [{ url: data.url }] });
    } catch (err) { updateRun(run.id, { status: 'error', error: String(err?.message || err) }); }
  };

  // ---------- Advert pipeline ----------
  const advertPoll = useCallback((jobId) => {
    clearInterval(advertPollRef.current);
    const tick = async () => {
      try {
        const d = await (await fetch(`/api/advert/status?jobId=${jobId}`)).json().catch(() => ({}));
        if (!mountedRef.current) return;
        setAdvert((prev) => ({ ...prev, job: d }));
        if (d.stageStatus === 'done' || d.stageStatus === 'error' || d.stageStatus === 'cancelled') clearInterval(advertPollRef.current);
      } catch {}
    };
    tick();
    advertPollRef.current = setInterval(tick, 2500);
  }, []);

  useEffect(() => () => clearInterval(advertPollRef.current), []);

  const startAdvert = async (e) => {
    e.preventDefault();
    const f = advert.form;
    if (f.mode === 'storyboard') {
      if (!String(f.storyboard || '').trim()) {
        setAdvert((prev) => ({ ...prev, job: { ...prev.job, stageStatus: 'error', error: 'Paste a storyboard first - there is nothing to render.' } }));
        return;
      }
    } else if (!f.prompt.trim() && !f.script.trim()) {
      return;
    }
    setAdvert((prev) => ({ ...prev, job: { stageStatus: 'queued', stages: {}, error: '', result: null, script: '', warnings: [] } }));
    try {
      const res = await fetch('/api/advert/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
      const d = await res.json().catch(() => ({}));
      if (d.error) { setAdvert((prev) => ({ ...prev, job: { ...prev.job, stageStatus: 'error', error: d.error } })); return; }
      advertPoll(d.jobId);
    } catch (err) { setAdvert((prev) => ({ ...prev, job: { ...prev.job, stageStatus: 'error', error: String(err?.message || err) } })); }
  };

  const cancelAdvert = async () => {
    if (advert.job?.id) { await fetch('/api/advert/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId: advert.job.id }) }); }
  };

  // ---------- Marketing ----------
  const runMarketing = async (kind, promptText, opts = {}) => {
    setMarket({ ...market, status: 'running', error: '' });
    try {
      let data;
      if (kind === 'seo') {
        const res = await fetch('/api/generate-seo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: promptText, model: settings.ollamaModel, platform: opts.platform, adFormat: opts.adFormat }) });
        data = await res.json().catch(() => ({}));
        if (data.error) { setMarket({ ...market, status: 'error', error: data.error }); return; }
        setMarket({ ...market, status: 'done', seo: data, text: '' });
      } else {
        const res = await fetch('/api/generate-text', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: promptText, type: kind, model: settings.ollamaModel, platform: opts.platform, adFormat: opts.adFormat }) });
        data = await res.json().catch(() => ({}));
        if (data.error) { setMarket({ ...market, status: 'error', error: data.error }); return; }
        setMarket({ ...market, status: 'done', text: data.result, seo: null });
      }
    } catch (err) { setMarket({ ...market, status: 'error', error: String(err?.message || err) }); }
  };

  const jumpToAdvert = (script, videoPrompt) => {
    setAdvert((prev) => ({ ...prev, product:null,productCaption:'', form: { ...prev.form, prompt: videoPrompt || '', script: script || '' } }));
    setActiveTab('advert');
  };

  const jumpToPoster = (text) => {
    setPosterOpts((o) => ({ ...o, text }));
    setActiveTab('poster');
  };

  const jumpToSocial = (text) => {
    setSocialPrefill({ text, ts: Date.now() });
    setActiveTab('social');
  };

  const jumpToVideo = (text) => { if (text) setPrompt(text); setActiveTab('video'); };
  const jumpToImage = (text) => { if (text) setPrompt(text); setActiveTab('image'); };
  const jumpToVoiceover = (text) => { if (text) setPrompt(text); setAudioOpts((o) => ({ ...o, mode: 'tts' })); setActiveTab('audio'); };
  const jumpToCampaign = (text) => { if (text) setMarket((s) => ({ ...s, prompt: text })); setActiveTab('marketing'); };

  const genieSendTo = (target, text) => {
    const body = String(text || '').trim();
    if (!body) return;
    if (target === 'video') return jumpToVideo(body);
    if (target === 'image') return jumpToImage(body);
    if (target === 'voice') return jumpToVoiceover(body);
    if (target === 'poster') return jumpToPoster(body);
    if (target === 'social') return jumpToSocial(body);
    if (target === 'advert') return jumpToAdvert('', body);
    if (target === 'campaign') return jumpToCampaign(body);
  };

  // ---------- Build studio ----------
  useEffect(() => {
    const onMsg = (ev) => {
      const d = ev.data || {};
      if (d.source !== 'pc-builder' || d.type !== 'pctgbuild:data') return;
      const list = Array.isArray(d.payload?.builds) ? d.payload.builds : [];
      setBuilds((prev) => {
        const merged = [...list];
        for (const b of prev) if (!list.some((x) => x.id === b.id)) merged.push(b);
        return merged.slice(0, 30);
      });
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const computeBuildTotal = (b) => {
    let total = 0;
    const sel = b?.selections || {};
    for (const val of Object.values(sel)) {
      const items = Array.isArray(val) ? val : val ? [val] : [];
      for (const it of items) total += (parseFloat(it?.price) || 0) * (it?.qty || 1);
    }
    return Math.ceil(total * 1.03);
  };

  const buildPartsText = (b) => {
    const sel = b?.selections || {};
    return Object.entries(sel).map(([cat, val]) => {
      const items = Array.isArray(val) ? val : val ? [val] : [];
      return items.map((it) => `${it?.name || ''}${it?.qty > 1 ? ' x' + it.qty : ''}`).join(' + ');
    }).filter(Boolean).join('\n');
  };

  const buildSummaryPrompt = (b) => {
    const sel = b?.selections || {};
    const pick = (cat) => { const v = sel[cat]; if (Array.isArray(v)) return v[0]?.name || ''; return v?.name || ''; };
    const cpu = pick('cpu'), gpu = pick('gpu'), ram = pick('ram'), mbd = pick('motherboard'), cs = pick('case'), psu = pick('psu');
    const title = b?.productName || b?.name;
    const skuLine = b?.sku ? `SKU: ${b.sku}\n` : '';
    return `Write factual, conversion-friendly marketing copy for this real custom PC build for pctechguyonline.com.\n\nBuild: ${title}\n${skuLine}CPU: ${cpu}\nGPU: ${gpu}\nRAM: ${ram}\nMotherboard: ${mbd}\nCase: ${cs}\nPSU: ${psu}\nPrice: £${computeBuildTotal(b)}\n\nUse accurate technical detail, a clear value proposition, and a 2-year warranty statement. Do not invent specs, parts or performance claims. Focus on honest performance, upgradeability, cooling, and the build quality.`;
  };

  const buildMockupPrompt = (b) => {
    const sel = b?.selections || {};
    const pick = (cat) => { const v = sel[cat]; if (Array.isArray(v)) return v[0]?.name || ''; return v?.name || ''; };
    const cs = pick('case'), cpu = pick('cpu'), gpu = pick('gpu'), cooler = pick('cooler'), ram = pick('ram');
    // The server-side poster route merges the parts-intel render-traits registry
    // into this prompt so the tower reflects the REAL product layout (case form
    // factor, glass panel, fans, GPU shroud) — never an invented/fantasy tower.
    return `pctgbuild e-commerce product photograph mockup of a real custom gaming PC, case: ${cs}, cpu: ${cpu}, gpu: ${gpu}, cooler: ${cooler}, ram: ${ram}, clean cable management, practical airflow, premium build quality, neutral studio background, realistic lighting, product shot, no fantasy backgrounds, no exaggerated sci-fi styling, no invented components`;
  };

  const makeMockup = (b) => {
    const [w, h] = posterOpts.size.split('x').map(Number);
    const sel = b?.selections || {};
    const pick = (cat) => { const v = sel[cat]; if (Array.isArray(v)) return v[0]?.name || ''; return v?.name || ''; };
    const parts = { case: pick('case'), cpu: pick('cpu'), gpu: pick('gpu'), cooler: pick('cooler'), ram: pick('ram'), motherboard: pick('motherboard'), psu: pick('psu') };
    const body = { prompt: buildMockupPrompt(b), mode: 'poster', clientId: clientIdRef.current, ckpt: settings.imageCkpt, width: w, height: h, text: `${b.name} — £${computeBuildTotal(b)}`, font_size: 4, color: '#ffffff', position: 'bottom', align: 'center', parts, mockup: true };
    startComfyRun({ mode: 'poster', prompt: `Mockup: ${b.name}`, body, meta: { buildId: b.id } });
  };

  const downloadBuildCsv = async (b) => {
    try {
      const res = await fetch('/api/build/csv', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...b, price: computeBuildTotal(b) }) });
      if (!res.ok) return;
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-listing.csv`;
      a.click();
    } catch {}
  };

  const marketThisBuild = async (b, kind = 'ad') => {
    setBuildMarket({ status: 'running', text: '', error: '' });
    try {
      const res = await fetch('/api/generate-text', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: buildSummaryPrompt(b), type: kind, model: settings.ollamaModel }) });
      const d = await res.json().catch(() => ({}));
      setBuildMarket(d.error ? { status: 'error', text: '', error: d.error } : { status: 'done', text: d.result, error: '' });
    } catch (err) { setBuildMarket({ status: 'error', text: '', error: String(err?.message || err) }); }
  };

  const publishBuild = async (b) => {
    try {
      const res = await fetch('/api/build/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ build: b }) });
      const d = await res.json().catch(() => ({}));
      if (d.error) return { error: d.error };
      const identity = { productName: d.name, sku: d.sku, headline: d.headline, description: d.description, catalogUrl: d.csvUrl };
      setBuilds((prev) => prev.map((x) => (x.id === b.id ? { ...x, ...identity, publishedAt: Date.now() } : x)));
      setActiveBuild((prev) => (prev && prev.id === b.id ? { ...prev, ...identity, publishedAt: Date.now() } : prev));
      return { data: identity };
    } catch (err) { return { error: String(err?.message || err) }; }
  };

  // ---------- Models ----------
  const refreshModels = useCallback(async () => {
    try { setModels(await (await fetch('/api/models')).json().catch(() => ({}))); } catch {}
    try { const d = await (await fetch('/api/models/install')).json().catch(() => ({})); setInstalls(d.installs || []); } catch {}
  }, []);

  useEffect(() => { if (activeTab === 'models') refreshModels(); }, [activeTab, refreshModels]);

  const installModel = async (source, name, url) => {
    try {
      const res = await fetch('/api/models/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, name, url }) });
      const d = await res.json().catch(() => ({}));
      if (d.installId) setTimeout(() => refreshModels(), 1000);
    } catch {}
  };

  useEffect(() => {
    if (activeTab !== 'models') return;
    const t = setInterval(refreshModels, 5000);
    return () => clearInterval(t);
  }, [activeTab, refreshModels]);

  // The route owns a fresh provider; retain explicit catalogue transfers across navigation.
  useEffect(() => {
    let handoff;
    try { handoff=takeCatalogueHandoff(activeTab); }
    catch(error) { console.warn('[catalogue] Product hand-off could not be read:',error.message);return; }
    if(!handoff)return;
    if(activeTab==='marketing'){
      setMarket(prev=>({...prev,prompt:handoff.prompt||'',status:'idle',error:''}));
      setMarketKind('social');
    }else if(activeTab==='advert'){
      setAdvert(prev=>({...prev,product:handoff.product||null,productCaption:handoff.caption||'',form:{...prev.form,prompt:handoff.prompt||'',referenceImage:handoff.image||null}}));
    }else if(activeTab==='editImage'){
      if(handoff.image)setEditorImage({url:handoff.image,name:handoff.title||'Catalogue product'});
      setEditorPrompt(handoff.prompt||'');
    }
  }, [activeTab]);

  // ---------- Derived values ----------
  const activeTabMeta = TABS.find((t) => t.id === activeTab);
  const NAV_SECTIONS = TAB_GROUPS.map((g) => ({ ...g, tabs: TABS.filter((t) => (TAB_GROUP_BY_ID[t.id] || 'system') === g.id) })).filter((g) => g.tabs.length > 0);
  const activeSection = NAV_SECTIONS.find((sec) => sec.tabs.some((t) => t.id === activeTab)) || NAV_SECTIONS[0];

  const ctx = {
    // Routing
    activeTab, setActiveTab, activeTabMeta, NAV_SECTIONS, activeSection,
    // Owner Portal deep-link
    manualCount, ownerFocus, setOwnerFocus, openOwnerPortal,
    // Health
    health, setHealth,
    // Social status
    socialStatus, setSocialStatus,
    // Health/status actions
    checkHealth, checkSocialStatus,
    // Backend
    backend, setBackend,
    // Settings
    settings, setSettings, saveSettings, settingsOpen, setSettingsOpen, settingsVersion, setSettingsVersion,
    // WebSocket
    wsConnected,
    // Clipboard
    copiedId, setCopiedId,
    // Toasts
    toasts, pushToast,
    // Auth
    authEnabled, setAuthEnabled, lanUrl,
    // Refresh
    lastRefreshed, setLastRefreshed,
    // Genie chat
    genieMessages, setGenieMessages, genieBusy, setGenieBusy, genieSendTo,
    // Generic studio
    prompt, setPrompt,
    runs, setRuns, updateRun, lastDoneRunId,
    imageOpts, setImageOpts,
    videoOpts, setVideoOpts, videoPreset, videoMaxLen, videoEstMb, videoOverLimit, selectVideoPreset,
    audioOpts, setAudioOpts,
    posterOpts, setPosterOpts,
    workflowJson, setWorkflowJson,
    injectCustom, setInjectCustom,
    studioRefImage, setStudioRefImage, studioRefUploading,
    // Image editor
    editorImage, setEditorImage, editorUploading, editorMode, setEditorMode,
    editorPrompt, setEditorPrompt, editorBusy, editorResult, setEditorResult,
    editorError, setEditorError,
    // History
    historyOpen, setHistoryOpen,
    // Advert
    advert, setAdvert,
    // Marketing
    marketKind, setMarketKind, market, setMarket,
    // Hub
    hub, loadHub,
    // Builds
    builds, setBuilds, activeBuild, setActiveBuild, buildMarket, setBuildMarket,
    // Models
    models, setModels, installs, setInstalls, installForm, setInstallForm,
    // Social prefill
    socialPrefill, setSocialPrefill,
    // Helpers
    assetUrl, copyText, logout,
    // Actions
    startComfyRun, cancelRun, handleStudioGenerate, startTtsRun,
    startAdvert, cancelAdvert,
    runMarketing,
    jumpToAdvert, jumpToPoster, jumpToSocial, jumpToVideo, jumpToImage, jumpToVoiceover, jumpToCampaign,
    computeBuildTotal, buildPartsText, makeMockup, downloadBuildCsv, publishBuild, marketThisBuild,
    uploadStudioRef, uploadEditorImage, processEditorImage,
    refreshModels, installModel,
    sampleGenieVoice, applyVoiceSettings, samplingVoice, sampleError, applyingVoice,
    // Constants
    KOKORO_VOICES, ICON_MAP,
  };

  return (
    <StudioContext.Provider value={ctx}>
      {children}
    </StudioContext.Provider>
  );
}

export function useStudio() {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio must be used within a StudioProvider');
  return ctx;
}


