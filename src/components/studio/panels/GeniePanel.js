'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  X, Plus, PanelLeftClose, Trash2, Paperclip, Volume2, Loader2, StopCircle,
  Clock, Mic, Sparkles, Video, Image as ImageIcon, Wand2, Share2, Music, FileText, Check,
} from 'lucide-react';
import { useStudio } from '../StudioContext';
import SafeMedia from '../SafeMedia';
import Markdown from './Markdown';

let moduleStopSpeech = null;

function AssetBlock({ asset }) {
  if (!asset || !asset.url) return null;
  return <SafeMedia type={asset.type} src={asset.url} caption={asset.caption} controls playsInline className="w-full max-h-72 object-contain rounded-lg border border-slate-200 bg-slate-100" />;
}

function JobChip({ job }) {
  const [state, setState] = useState({ stage: 'running', stageStatus: 'running', error: '', result: null });
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch(job.statusUrl);
        const d = await res.json().catch(() => ({}));
        if (!alive) return;
        setState({ stage: d.stage || 'running', stageStatus: d.stageStatus || 'running', error: d.error || '', result: d.result || null });
      } catch {}
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [job.statusUrl]);

  const done = state.stageStatus === 'done' || state.stageStatus === 'published' || !!state.result;
  const failed = state.stageStatus === 'error' || state.stageStatus === 'cancelled';
  return (
    <div className="rounded-lg border border-slate-200 bg-white/70 p-2 text-xs text-slate-600">
      <div className="flex items-center gap-2">
        {failed ? (
          <X className="w-4 h-4 text-rose-500 shrink-0" />
        ) : done ? (
          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
        ) : (
          <Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)] shrink-0" />
        )}
        <span className="font-medium capitalize">{String(state.stage || job.kind || 'job')}</span>
        <span className="text-slate-400">·</span>
        <span className={failed ? 'text-rose-500' : ''}>{failed ? state.error || 'Failed' : done ? 'Done' : 'Running…'}</span>
      </div>
      {state.result && state.result.url && (
        <div className="mt-2">
          <SafeMedia type="video" src={state.result.url} controls playsInline className="w-full max-h-72 rounded-lg bg-black" />
        </div>
      )}
    </div>
  );
}

function CreatedPostsBlock({ posts, onUpdate }) {
  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState('');
  const [rejecting, setRejecting] = useState(null);

  const startEdit = (post) => {
    setEditing(post.id);
    setEditText(post.message);
  };

  const saveEdit = async (post) => {
    try {
      await fetch('/api/schedule', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: post.id, message: editText }) });
    } catch {}
    onUpdate({ ...post, message: editText, _action: 'edited' });
    setEditing(null);
  };

  const rejectPost = async (post) => {
    setRejecting(post.id);
    try {
      await fetch(`/api/schedule?id=${encodeURIComponent(post.id)}`, { method: 'DELETE' });
      onUpdate({ ...post, _action: 'rejected' });
    } catch {} finally { setRejecting(null); }
  };

  const approvePost = (post) => {
    onUpdate({ ...post, _action: 'approved' });
  };

  if (!Array.isArray(posts) || !posts.length) return null;

  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-center gap-1.5 mb-1">
        <FileText className="w-3.5 h-3.5 text-[var(--pctg-primary)]" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--pctg-primary)]">Created posts — review before publishing</span>
      </div>
      {posts.map((post) => (
        <div key={post.id} className="border border-slate-200 rounded-lg p-3 bg-white/80">
          {editing === post.id ? (
            <div className="space-y-2">
              <textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={3} className="w-full bg-white border border-slate-300 rounded-md p-2 text-xs text-slate-800 focus:outline-none focus:border-[var(--pctg-primary)] resize-none" />
              <div className="flex gap-1.5">
                <button onClick={() => saveEdit(post)} className="text-[11px] px-2.5 py-1 rounded-md bg-[var(--pctg-primary)] text-white hover:bg-[#0B6FD6]">Save</button>
                <button onClick={() => setEditing(null)} className="text-[11px] px-2.5 py-1 rounded-md bg-slate-200 text-slate-600 hover:bg-slate-300">Cancel</button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-700 whitespace-pre-wrap mb-2">{post.message}</p>
              {(post.imageUrl || post.videoUrl) && (
                <div className="mb-2">
                  {post.videoUrl ? (
                    <SafeMedia type="video" src={post.videoUrl} controls playsInline className="w-full max-h-48 object-contain rounded-md bg-black" />
                  ) : (
                    <SafeMedia type="image" src={post.imageUrl} alt="Post visual" caption="Post visual" className="w-full max-h-48 object-contain rounded-md bg-black" />
                  )}
                </div>
              )}
              <div className="flex items-center gap-2 text-[10px] text-slate-400 mb-2">
                <span>Scheduled: {new Date(post.scheduledFor).toLocaleString()}</span>
                <span>·</span>
                <span>{(post.platforms || []).join(', ')}</span>
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => approvePost(post)} className="text-[11px] px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-600 border border-emerald-200 hover:bg-emerald-500/20">✓ Approve</button>
                <button onClick={() => startEdit(post)} className="text-[11px] px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200">Edit</button>
                <button onClick={() => rejectPost(post)} disabled={rejecting === post.id} className="text-[11px] px-2.5 py-1 rounded-md bg-rose-500/10 text-rose-600 border border-rose-200 hover:bg-rose-500/20 disabled:opacity-50">{rejecting === post.id ? 'Rejecting…' : '✕ Reject'}</button>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

const GENIE_SUGGESTIONS = [
  'Give me this week\'s CEO brief — what should the business do next?',
  'What are the biggest opportunities to grow sales right now?',
  'Find me free ways to build brand awareness this month.',
  'Research new tools or tactics that would help us grow.',
  'Do a full health + improvement report on the whole operation.',
  'What paths should we chase for funding?',
  'Create and schedule a week of social posts.',
  'Suggest a £1500 1440p gaming build + marketing caption.',
  'What is working for our competitors right now?',
  'How do I improve leads and conversions?',
  'Update your own knowledge from the web and tell me what you learned.',
  'Probe the competitors and tell me gaps we can win on.',
  'Hunt the UK/IE market for people wanting to buy a PC and add them to the pipeline.',
  'Research how to get us registered to sell on Amazon UK / eBay / price comparison sites.',
  'Find OEM and component brands (NVIDIA, AMD, Intel, Corsair) that will send samples or accept us as testers/reviewers/affiliates.',
  'Set 3 measurable growth goals, assign workers, and prove you\'re accountable for them.',
  'Run market research on UK PC trends, GPU prices and builder demand.',
  'Sync every Facebook / Instagram / TikTok / YouTube post into the brand brain so you stay up to date on my voice.',
];

export default function GeniePanel() {
  const { genieMessages: messages, setGenieMessages: setMessages, genieBusy: busy, setGenieBusy: setBusy, genieSendTo: onSendTo } = useStudio();
  const [input, setInput] = useState('');
  const [voice, setVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [previewSession, setPreviewSession] = useState(null);
  const [historySessions, setHistorySessions] = useState([]);
  const [voiceSettings, setVoiceSettings] = useState({ ttsProvider: 'kokoro', kokoroVoice: 'bm_daniel', fishVoice: '' });
  const [activityIndex, setActivityIndex] = useState(0);
  const scrollRef = useRef(null);
  const voiceRef = useRef(false);
  const welcomeLoadedRef = useRef(false);
  const audioRef = useRef(null);
  const abortRef = useRef(null);
  const fileInputRef = useRef(null);
  const historyKey = 'aigen-genie-history';
  const sessionIdRef = useRef('current');
  voiceRef.current = voice;

  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then((d) => {
      setVoiceSettings({ ttsProvider: d.ttsProvider || 'kokoro', kokoroVoice: d.kokoroVoice || 'bm_daniel', fishVoice: d.fishVoice || '' });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy]);

  const activitySteps = [
    'Reviewing the business state',
    'Checking live context across ops, finance, marketing, sales',
    'Deciding the best next action',
    'Running the right tools and outputs',
    'Writing your answer',
  ];

  useEffect(() => {
    if (!busy) {
      setActivityIndex(0);
      return undefined;
    }
    const id = setInterval(() => setActivityIndex((current) => (current + 1) % activitySteps.length), 1800);
    return () => clearInterval(id);
  }, [busy, activitySteps.length]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || '{"sessions":[]}');
      if (Array.isArray(saved.sessions)) setHistorySessions([...saved.sessions].sort((a, b) => (b.updatedAt || b.timestamp || 0) - (a.updatedAt || a.timestamp || 0)));
    } catch {}
  }, []);

  useEffect(() => {
    if (messages.length <= 1) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || '{"sessions":[]}');
      const id = sessionIdRef.current;
      const title = (messages.find((m) => m.role === 'user')?.content || '').slice(0, 60) || 'New chat';
      const existing = (Array.isArray(saved.sessions) ? saved.sessions : []).find((s) => s.id === id);
      const now = Date.now();
      const session = { id, title, timestamp: existing?.timestamp || now, updatedAt: now, messages: messages.map((m) => ({ role: m.role, content: m.content, assets: m.assets, jobs: m.jobs, usedTools: m.usedTools, suggestions: m.suggestions, createdPosts: m.createdPosts })) };
      if (existing) {
        saved.sessions = saved.sessions.map((s) => (s.id === id ? session : s));
      } else {
        saved.sessions = [session, ...saved.sessions];
      }
      saved.sessions = saved.sessions.sort((a, b) => (b.updatedAt || b.timestamp || 0) - (a.updatedAt || a.timestamp || 0)).slice(0, 50);
      localStorage.setItem(historyKey, JSON.stringify(saved));
      setHistorySessions(saved.sessions);
    } catch {}
  }, [messages]);

  const loadSession = (session) => {
    if (busy) return;
    sessionIdRef.current = session.id;
    setPreviewSession(null);
    setMessages(session.messages || []);
  };

  const deleteSession = (id) => {
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || '{"sessions":[]}');
      saved.sessions = saved.sessions.filter((s) => s.id !== id);
      localStorage.setItem(historyKey, JSON.stringify(saved));
      setHistorySessions(saved.sessions);
    } catch {}
  };

  const startNewChat = () => {
    if (busy) return;
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || '{"sessions":[]}');
      if (sessionIdRef.current === 'current' && Array.isArray(saved.sessions)) {
        const cur = saved.sessions.find((s) => s.id === 'current');
        if (cur && cur.messages && cur.messages.length > 1) {
          const finalized = { ...cur, id: 'g-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) };
          saved.sessions = saved.sessions.map((s) => (s.id === 'current' ? finalized : s));
          localStorage.setItem(historyKey, JSON.stringify(saved));
          setHistorySessions(saved.sessions);
        }
      }
    } catch {}
    sessionIdRef.current = 'current';
    setPreviewSession(null);
    setMessages([{ role: 'assistant', content: "Hey Boss. I'm your AI Chief Executive — I run pctechguyonline for you. I spent years at Overclockers UK learning this industry inside out, and now I bring all of that to your business. I manage operations, finance, marketing, strategy and sales, and I work with the authority of a real CEO: I spot problems, chase opportunities, find free tools and funding, and push the business forward so you don't have to manage every detail. I also continuously upgrade my own knowledge — I research, learn, and feed new plays back into myself so I get better for you over time. Ask me for a CEO brief, the next best move, a funding hunt, a free-marketing plan, or to just take care of something." }]);
    welcomeLoadedRef.current = false;
  };

  const uploadAttachment = async (file) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('files', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.files?.[0]?.url) {
        setAttachments((prev) => [...prev, { url: data.files[0].url, name: data.files[0].name, type: data.files[0].type, size: data.files[0].size }]);
      }
    } catch {} finally { setUploading(false); }
  };

  const removeAttachment = (idx) => setAttachments((prev) => prev.filter((_, i) => i !== idx));

  const handleDrop = (e) => {
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (files) Array.from(files).forEach((f) => uploadAttachment(f));
  };

  const speakClean = (text) => {
    return String(text || '')
      .replace(/[#*`>[\]|_\\/=]/g, ' ')
      .replace(/&/g, ' and ')
      .replace(/@/g, ' at ')
      .replace(/%/g, ' percent ')
      .replace(/\$/g, ' dollars ')
      .replace(/£/g, ' pounds ')
      .replace(/€/g, ' euros ')
      .replace(/©/g, ' copyright ')
      .replace(/®/g, ' registered ')
      .replace(/™/g, ' trademark ')
      .replace(/\+/g, ' plus ')
      .replace(/=/g, ' equals ')
      .replace(/#/g, ' number ')
      .replace(/~/g, ' approximately ')
      .replace(/</g, ' less than ')
      .replace(/>/g, ' greater than ')
      .replace(/[\u{1F600}-\u{1F9FF}]/gu, '')
      .replace(/[\u{2600}-\u{26FF}]/gu, '')
      .replace(/[\u{2700}-\u{27BF}]/gu, '')
      .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
      .replace(/[\u{200D}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const speechGenRef = useRef(0);
  const stopSpeech = useCallback(() => {
    speechGenRef.current++;
    try { window.speechSynthesis?.cancel(); } catch {}
    const a = audioRef.current;
    if (a) {
      try { a.pause(); a.onended = null; a.onerror = null; } catch {}
      audioRef.current = null;
    }
  }, []);

  useEffect(() => {
    moduleStopSpeech = stopSpeech;
    return () => { moduleStopSpeech = null; };
  }, [stopSpeech]);

  const speak = useCallback((text) => {
    const plain = speakClean(text);
    if (!plain) return;
    try {
      stopSpeech();
      const gen = speechGenRef.current;
      const ttsBody = { text: plain.slice(0, 2000), provider: voiceSettings.ttsProvider };
      if (voiceSettings.ttsProvider === 'kokoro') ttsBody.voice = voiceSettings.kokoroVoice;
      else if (voiceSettings.ttsProvider === 'fish') ttsBody.voice = voiceSettings.fishVoice;
      fetch('/api/genie/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ttsBody),
      })
        .then((res) => {
          if (!res.ok) throw new Error(`tts ${res.status}`);
          return res.blob();
        })
        .then((blob) => {
          if (gen !== speechGenRef.current) return;
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => {
            if (speechGenRef.current === gen) audioRef.current = null;
            URL.revokeObjectURL(url);
          };
          audio.onerror = () => {
            if (speechGenRef.current === gen) audioRef.current = null;
            URL.revokeObjectURL(url);
          };
          audio.play().catch(() => {});
        })
        .catch(() => {
          if (gen !== speechGenRef.current) return;
          const u = new SpeechSynthesisUtterance(plain);
          u.rate = 1.02;
          u.pitch = 1.0;
          const vs = window.speechSynthesis?.getVoices?.() || [];
          const v =
            vs.find((x) => x.name?.toLowerCase().includes('friendlyneighbor')) ||
            vs.find((x) => x.lang?.toLowerCase().startsWith('en-gb')) ||
            vs.find((x) => x.lang?.toLowerCase().startsWith('en'));
          if (v) u.voice = v;
          window.speechSynthesis?.speak(u);
        });
    } catch {}
  }, [stopSpeech, voiceSettings, speakClean]);

  const startListening = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setInput((v) => (v ? v + ' ' : '') + '(voice input not supported in this browser)');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-GB';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const t = e.results?.[0]?.[0]?.transcript || '';
      setInput((v) => (v ? v + ' ' : '') + t);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const loadWelcome = useCallback(async () => {
    if (welcomeLoadedRef.current) return;
    welcomeLoadedRef.current = true;
    try {
      const res = await fetch('/api/genie/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ welcome: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.result) {
        setMessages((prev) => {
          const rest = prev.length ? prev.slice(1) : [];
          return [{ role: 'assistant', content: d.result, suggestions: d.suggestions || [] }, ...rest];
        });
        if (voiceRef.current) speak(d.result);
      }
    } catch {}
  }, [setMessages, speak]);

  useEffect(() => {
    loadWelcome();
  }, [loadWelcome]);

  const toggleVoice = () => {
    setVoice((v) => {
      const nv = !v;
      if (nv) {
        const last = messages[messages.length - 1];
        if (last && last.role === 'assistant' && last.content) speak(last.content);
      } else {
        stopSpeech();
      }
      return nv;
    });
  };

  const send = async (text) => {
    const msg = String(text || '').trim();
    if (!msg || busy) return;
    const userAttachments = [...attachments];
    setAttachments([]);
    const userMsg = { role: 'user', content: msg, attachments: userAttachments.length ? userAttachments : undefined };
    const next = [...messages, userMsg];
    setMessages(next);
    setInput('');
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch('/api/genie/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next, attachments: userAttachments }),
        signal: ctrl.signal,
      });
      const parseStream = async () => {
        if (!res.ok || !res.body) {
          const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
          throw new Error(err?.error || `HTTP ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let acc = '';
        const appendIndex = next.length; // the new assistant message is at index next.length
        setMessages((prev) => [...prev, { role: 'assistant', content: '', partial: true }]);
        const update = (content) => {
          setMessages((prev) => prev.map((m, i) => (i === appendIndex ? { ...m, content } : m)));
        };
        const commit = (meta) => {
          setMessages((prev) => prev.map((m, i) => (i === appendIndex ? { ...m, content: meta.result || acc, partial: false, assets: meta.assets || [], jobs: meta.jobs || [], publishResults: meta.publishResults || [], usedTools: meta.usedTools || [], createdPosts: meta.createdPosts || [] } : m)));
          if (voiceRef.current && (meta.result || acc)) speak(meta.result || acc);
        };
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
            if (typeof obj.t === 'string') {
              acc += obj.t;
              update(acc);
            } else if (obj.done) {
              commit(obj);
              return;
            }
          }
        }
        // stream ended without done frame
        setMessages((prev) => prev.map((m, i) => (i === appendIndex ? { ...m, content: acc, partial: false } : m)));
        if (voiceRef.current && acc) speak(acc);
      };
      await parseStream();
    } catch (err) {
      if (err.name === 'AbortError') {
        setMessages((prev) => {
          const arr = prev.slice();
          const last = arr[arr.length - 1];
          if (last && last.partial) arr[arr.length - 1] = { role: 'assistant', content: last.content || 'Generation stopped.', partial: false };
          else arr.push({ role: 'assistant', content: 'Generation stopped.' });
          return arr;
        });
      } else {
        setMessages((prev) => {
          const arr = prev.slice();
          const last = arr[arr.length - 1];
          if (last && last.partial) arr[arr.length - 1] = { role: 'assistant', content: last.content || `⚠️ ${String(err?.message || err)}`, partial: false };
          else arr.push({ role: 'assistant', content: `⚠️ ${String(err?.message || err)}` });
          return arr;
        });
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const stopGeneration = () => {
    if (abortRef.current) { abortRef.current.abort(); abortRef.current = null; }
    stopSpeech();
  };

  const renderAttachments = (atts) => {
    if (!Array.isArray(atts) || !atts.length) return null;
    return (
      <div className="flex flex-wrap gap-1.5 mt-2">
        {atts.map((a, i) => (
          <a key={i} href={a.url} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-full bg-slate-200 text-slate-600 hover:bg-slate-300 border border-slate-300">
            <Paperclip className="w-3 h-3" />{a.name}
          </a>
        ))}
      </div>
    );
  };

  const renderSessionPreview = () => {
    if (!previewSession) return null;
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800">
          <span className="text-xs text-slate-400 font-medium truncate">{previewSession.title}</span>
          <div className="flex items-center gap-2">
            <button onClick={() => loadSession(previewSession)} className="text-xs px-2 py-1 rounded-md bg-[var(--pctg-primary)] text-white hover:bg-[#0B6FD6]">Load chat</button>
            <button onClick={() => setPreviewSession(null)} className="text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {(previewSession.messages || []).map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed break-words ${m.role === 'user' ? 'bg-[var(--pctg-primary)]/60 text-white/90 rounded-br-sm whitespace-pre-wrap' : 'bg-slate-800 text-slate-300 rounded-bl-sm'}`}>
                {m.role === 'user' ? m.content : <Markdown text={m.content} />}
                {renderAttachments(m.attachments)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-[60vh]" onDrop={handleDrop} onDragOver={(e) => e.preventDefault()}>
      {historyOpen && (
        <div className="w-64 shrink-0 border-r border-slate-800 bg-slate-900/80 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
            <span className="text-xs font-semibold text-slate-300">Chat history</span>
            <div className="flex items-center gap-1">
              <button onClick={startNewChat} title="New chat" className="p-1 rounded text-slate-400 hover:text-[var(--pctg-primary)]"><Plus className="w-4 h-4" /></button>
              <button onClick={() => setHistoryOpen(false)} className="p-1 text-slate-400 hover:text-white"><PanelLeftClose className="w-4 h-4" /></button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {historySessions.length === 0 && <p className="text-xs text-slate-500 p-3">No past chats yet.</p>}
            {historySessions.map((s) => (
              <div key={s.id} onClick={() => setPreviewSession(s)}
                className={`px-3 py-2.5 border-b border-slate-800/50 cursor-pointer hover:bg-slate-800/50 transition-colors ${previewSession?.id === s.id ? 'bg-slate-800/70' : ''}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-200 truncate flex-1">{s.title}</p>
                  <button onClick={(e) => { e.stopPropagation(); deleteSession(s.id); }} className="text-slate-600 hover:text-rose-400 shrink-0"><Trash2 className="w-3 h-3" /></button>
                </div>
                <p className="text-[10px] text-slate-500 mt-0.5">{new Date(s.timestamp).toLocaleDateString()} {new Date(s.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {previewSession ? renderSessionPreview() : (
          <div className="border border-slate-800 bg-slate-900/50 rounded-xl flex flex-col flex-1 overflow-hidden">
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed break-words ${m.role === 'user' ? 'bg-[var(--pctg-primary)] text-white rounded-br-sm whitespace-pre-wrap' : 'bg-slate-100 border border-slate-200 text-slate-800 rounded-bl-sm'}`}>
                    {m.role === 'user' ? m.content : <Markdown text={m.content} />}
                    {renderAttachments(m.attachments)}
                    {m.role !== 'user' && onSendTo && typeof m.content === 'string' && m.content.length > 60 && (
                      <div className="mt-2 pt-2 border-t border-slate-200/70 flex flex-wrap gap-1 items-center">
                        <span className="text-[10px] text-slate-500 uppercase tracking-wider mr-1">Send to:</span>
                        {([['video', 'Video Studio', Video], ['image', 'Image Studio', ImageIcon], ['poster', 'Poster', Wand2], ['social', 'Social', Share2], ['voice', 'Voiceover', Music], ['campaign', 'Marketing Suite', FileText]]).map(([id, label, Ic]) => (
                          <button key={id} onClick={() => onSendTo(id, m.content)} title={`Open ${label} with this text prefilled`}
                            className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-slate-300 hover:border-[var(--pctg-primary)] hover:text-[var(--pctg-primary)] flex items-center gap-1 transition-colors">
                            <Ic className="w-3 h-3" /> {label}
                          </button>
                        ))}
                      </div>
                    )}
                    {m.role !== 'user' && Array.isArray(m.usedTools) && m.usedTools.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {m.usedTools.map((t, i) => (
                          <span key={`${t}-${i}`} className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--pctg-primary)]/10 text-[var(--pctg-primary)] border border-[var(--pctg-primary)]/30 font-medium">⚙ {t}</span>
                        ))}
                      </div>
                    )}
                    {m.role !== 'user' && Array.isArray(m.assets) && m.assets.length > 0 && (
                      <div className="mt-2 space-y-2">
                        {m.assets.map((a, j) => <AssetBlock key={j} asset={a} />)}
                      </div>
                    )}
                    {m.role !== 'user' && Array.isArray(m.jobs) && m.jobs.length > 0 && (
                      <div className="mt-2 space-y-2">
                        {m.jobs.map((jb) => <JobChip key={jb.id} job={jb} />)}
                      </div>
                    )}
                    {m.role !== 'user' && Array.isArray(m.publishResults) && m.publishResults.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {m.publishResults.map((r, j) => (
                          <span key={j} className={`text-[10px] px-1.5 py-0.5 rounded-full border font-medium ${r.ok ? 'bg-emerald-50 text-emerald-600 border-emerald-200' : 'bg-rose-50 text-rose-600 border-rose-200'}`}>
                            {r.platform} {r.ok ? `✓ ${r.id || 'posted'}` : `✕ ${r.error || 'failed'}`}
                          </span>
                        ))}
                      </div>
                    )}
                    {m.role !== 'user' && Array.isArray(m.createdPosts) && m.createdPosts.length > 0 && m.createdPosts.some((p) => p._action !== 'rejected') && (
                      <CreatedPostsBlock
                        posts={m.createdPosts.filter((p) => p._action !== 'rejected')}
                        onUpdate={(updated) => {
                          setMessages((prev) => prev.map((msg, idx) => idx === i ? { ...msg, createdPosts: msg.createdPosts.map((p) => p.id === updated.id ? updated : p) } : msg));
                        }}
                      />
                    )}
                    {m.role !== 'user' && (
                      <div className="mt-2 flex items-start gap-2">
                        {Array.isArray(m.suggestions) && m.suggestions.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {m.suggestions.map((sg, k) => (
                              <button key={k} onClick={() => send(sg)} disabled={busy}
                                className="text-[11px] px-2.5 py-1 rounded-full bg-white border border-[var(--pctg-primary)]/30 text-[var(--pctg-primary)] hover:bg-[var(--pctg-primary)]/10 disabled:opacity-50 text-left">
                                {sg}
                              </button>
                            ))}
                          </div>
                        )}
                        <button onClick={() => speak(m.content)} title="Speak this message" className="ml-auto shrink-0 text-slate-400 hover:text-[var(--pctg-primary)]">
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="flex justify-start">
                  <div className="bg-slate-100 border border-slate-200 text-slate-600 rounded-xl rounded-bl-sm px-4 py-3 text-sm flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" />
                    <span><span className="font-medium">Genie is working:</span> {activitySteps[activityIndex]}</span>
                    <button onClick={stopGeneration} title="Stop generation" className="ml-2 p-1 rounded-md text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"><StopCircle className="w-4 h-4" /></button>
                  </div>
                </div>
              )}
            </div>
            <div className="border-t border-slate-800 p-3 space-y-2">
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {attachments.map((a, i) => (
                    <span key={i} className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                      <Paperclip className="w-3 h-3" />{a.name}
                      <button onClick={() => removeAttachment(i)} className="ml-0.5 text-slate-500 hover:text-rose-400"><X className="w-3 h-3" /></button>
                    </span>
                  ))}
                </div>
              )}
              {messages.length <= 1 && attachments.length === 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {GENIE_SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => send(s)} disabled={busy}
                      className="text-xs px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 hover:bg-[var(--pctg-primary)]/10 hover:border-[var(--pctg-primary)]/40 disabled:opacity-50 text-left">
                      {s}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <button onClick={() => setHistoryOpen((v) => !v)} title="Chat history"
                  className={`p-2 rounded-lg border ${historyOpen ? 'border-[var(--pctg-primary)] text-[var(--pctg-primary)] bg-[var(--pctg-primary)]/10' : 'border-slate-700 text-slate-400 hover:text-[var(--pctg-primary)] hover:border-[var(--pctg-primary)]/40'}`}>
                  <Clock className="w-4 h-4" />
                </button>
                <button onClick={() => fileInputRef.current?.click()} disabled={busy || uploading} title="Attach files"
                  className="p-2 rounded-lg border border-slate-700 text-slate-400 hover:text-[var(--pctg-primary)] hover:border-[var(--pctg-primary)]/40 disabled:opacity-50">
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
                </button>
                <input ref={fileInputRef} type="file" multiple accept="image/*,.pdf,.txt,.csv,.md,audio/*,video/*" className="hidden" onChange={(e) => { Array.from(e.target.files || []).forEach((f) => uploadAttachment(f)); e.target.value = ''; }} />
                <button onClick={startListening} disabled={busy || listening} title={listening ? 'Listening…' : 'Speak your question'}
                  className="p-2 rounded-lg border border-slate-700 text-slate-400 hover:text-[var(--pctg-primary)] hover:border-[var(--pctg-primary)]/40 disabled:opacity-50">
                  {listening ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
                </button>
                <button onClick={toggleVoice} title={voice ? 'Voice output on — click to mute' : 'Voice output off — click to enable'}
                  className={`p-2 rounded-lg border ${voice ? 'border-[var(--pctg-primary)] text-[var(--pctg-primary)] bg-[var(--pctg-primary)]/10' : 'border-slate-700 text-slate-400 hover:text-[var(--pctg-primary)] hover:border-[var(--pctg-primary)]/40'}`}>
                  <Volume2 className="w-4 h-4" />
                </button>
                <span className="text-[10px] text-slate-500 hidden sm:inline">voice {voice ? 'on' : 'off'}</span>
              </div>
              <div className="flex gap-2">
                <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }}
                  placeholder={busy ? 'Genie is working… (click ⏹ to stop)' : 'Ask the Marketing Genie anything… (Enter to send, Shift+Enter for a new line)'}
                  rows={2}
                  disabled={busy}
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] resize-none disabled:opacity-50" />
                {busy ? (
                  <button onClick={stopGeneration}
                    className="px-5 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-lg text-sm font-medium flex items-center gap-2 shrink-0">
                    <StopCircle className="w-4 h-4" /> Stop
                  </button>
                ) : (
                  <button onClick={() => send(input)} disabled={!input.trim()}
                    className="px-5 py-2 bg-gradient-to-r from-[#1E9BFF] to-[#0B6FD6] hover:from-[#0B6FD6] hover:to-[#0B6FD6] text-white rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-50 shrink-0">
                    <Sparkles className="w-4 h-4" /> Send
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        <div className="flex items-center justify-between pt-2">
          <p className="text-xs text-slate-500">Your AI CEO · ex-Overclockers · runs operations, finance, marketing, strategy & sales for pctechguyonline · commands a 24/7 worker force · hunts buyers, probes competitors, opens sales channels & OEM programmes · sets goals and is accountable for results.</p>
          <button onClick={() => setMessages((prev) => prev.slice(0, 1))} disabled={busy || messages.length <= 1} className="text-xs text-slate-500 hover:text-rose-400 flex items-center gap-1 disabled:opacity-50">
            <Trash2 className="w-3.5 h-3.5" /> Clear chat
          </button>
        </div>
      </div>
    </div>
  );
}
