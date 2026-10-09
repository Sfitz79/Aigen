'use client';

import { useState, useEffect } from 'react';
import { Loader2, RefreshCw, Check, Copy, Sparkles } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

export default function AlertsCalendarPanel() {
  const { copiedId, copyText, jumpToSocial } = useStudio();
  const [view, setView] = useState('alerts');
  const [alerts, setAlerts] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [msg, setMsg] = useState('');
  const [events, setEvents] = useState({ upcoming: [], all: [] });
  const [planning, setPlanning] = useState(null);

  const loadAlerts = async () => {
    try { const d = await (await fetch('/api/alerts')).json(); setAlerts(d.alerts || []); } catch {}
  };
  const loadEvents = async () => {
    try { const d = await (await fetch('/api/calendar')).json(); setEvents(d); } catch {}
  };

  useEffect(() => { loadAlerts(); loadEvents(); }, []);

  const scan = async () => {
    setScanning(true); setMsg('');
    try {
      const d = await (await fetch('/api/alerts', { method: 'POST' })).json();
      setAlerts(d.alerts || []);
      setMsg(d.found > 0 ? `Found ${d.found} new signal(s) — drafted ${d.drafted} post(s).` : 'No new signals right now.');
    } catch (err) { setMsg(String(err?.message || err)); }
    setScanning(false);
  };

  const setStatus = async (id, status) => {
    const d = await (await fetch('/api/alerts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status }) })).json();
    setAlerts(d.alerts || []);
  };

  const planEvent = async (e) => {
    setPlanning({ name: e.name });
    try {
      const d = await (await fetch('/api/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: e }) })).json();
      if (d.error) { setPlanning({ name: e.name, error: d.error }); return; }
      setPlanning(d);
    } catch (err) { setPlanning({ name: e.name, error: String(err?.message || err) }); }
  };

  const openAlerts = alerts.filter((a) => a.status === 'new');
  const kindBadge = (label) => label === 'New hardware launch' ? 'bg-sky-500/20 text-sky-300' : label === 'Price / deal' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300';

  return (
    <div className="space-y-6">
      <div className="flex gap-2">
        <button onClick={() => setView('alerts')} className={`px-4 py-2 rounded-lg text-sm font-medium ${view === 'alerts' ? 'bg-[var(--pctg-primary)] text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}>Reactive alerts{openAlerts.length > 0 ? ` (${openAlerts.length})` : ''}</button>
        <button onClick={() => setView('calendar')} className={`px-4 py-2 rounded-lg text-sm font-medium ${view === 'calendar' ? 'bg-[var(--pctg-primary)] text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}>Growth calendar</button>
      </div>

      {view === 'alerts' && (
        <>
          <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <PanelLabel>Scan for launches, restocks &amp; deals</PanelLabel>
                <p className="text-[11px] text-slate-500 mt-1">Checks cached market + competitor items. AI drafts a reactive post for the strongest signals — you approve, tweak and post.</p>
              </div>
              <button onClick={scan} disabled={scanning} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50">
                {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} {scanning ? 'Scanning…' : 'Scan now'}
              </button>
            </div>
            {msg && <div className={`text-xs rounded-lg p-2 border ${msg.startsWith('Found') || msg.startsWith('No') ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>{msg}</div>}
            <p className="text-[11px] text-slate-500">Tip: run Market Pulse → Pull signals and Trends → Fetch first, so the scan has fresh feeds to work from.</p>
          </div>

          {alerts.length > 0 && (
            <div className="space-y-3">
              {alerts.map((a) => (
                <div key={a.id} className={`border rounded-xl p-5 space-y-3 ${a.status === 'new' ? 'border-amber-500/40 bg-amber-500/5' : a.status === 'approved' ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-slate-800 bg-slate-900/40 opacity-60'}`}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${kindBadge(a.label)}`}>{a.label}</span>
                    <span className="text-[10px] text-slate-500">{a.source} · {new Date(a.createdAt).toLocaleString()}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded uppercase ${a.status === 'new' ? 'bg-amber-500/20 text-amber-300' : a.status === 'approved' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-400'}`}>{a.status}</span>
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-200">{a.title}</div>
                    {a.snippet && <p className="text-xs text-slate-500 mt-1">{a.snippet}</p>}
                    {a.url && <a href={a.url} target="_blank" rel="noreferrer" className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f] break-all">View source ↗</a>}
                  </div>
                  {a.post && (
                    <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] text-slate-500 uppercase tracking-wider">Drafted post</span>
                        <button onClick={() => copyText(`alert-${a.id}`, a.post)} className="text-xs px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded flex items-center gap-1.5">
                          {copiedId === `alert-${a.id}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />} Copy
                        </button>
                      </div>
                      <p className="text-xs text-slate-300 whitespace-pre-wrap">{a.post}</p>
                    </div>
                  )}
                  <div className="flex gap-2">
                    {a.post ? (
                      <button onClick={() => { jumpToSocial(''); }} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md">Open Social to post →</button>
                    ) : (
                      <span className="text-[11px] text-slate-500 self-center">No AI draft — react manually.</span>
                    )}
                    <div className="flex-1" />
                    <button onClick={() => setStatus(a.id, 'approved')} disabled={a.status === 'approved'} className="text-xs px-3 py-1.5 bg-emerald-600/80 hover:bg-emerald-500 rounded-md disabled:opacity-40">Approve</button>
                    <button onClick={() => setStatus(a.id, 'dismissed')} disabled={a.status !== 'new'} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md disabled:opacity-40">Dismiss</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {alerts.length === 0 && (
            <div className="border border-dashed border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
              No alerts yet. Hit <span className="text-slate-300">Scan now</span> after a market pull to catch the first signals.
            </div>
          )}
        </>
      )}

      {view === 'calendar' && (
        <>
          <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6">
            <PanelLabel>Sales, hardware launches &amp; seasonal demand</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">Seed events live in <span className="font-mono">public/calendar/events.json</span>. Click a card to generate a campaign plan with angles, post hooks and an email subject.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {events.upcoming?.map((e) => (
              <div key={e.name} className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded uppercase ${e.type === 'sale' ? 'bg-emerald-500/20 text-emerald-300' : e.type === 'hardware' ? 'bg-sky-500/20 text-sky-300' : 'bg-violet-500/20 text-violet-300'}`}>{e.type}</span>
                  <span className="text-[10px] text-slate-500">{e.daysUntil >= 0 ? `${e.daysUntil}d away` : 'now'}</span>
                </div>
                <div className="text-sm font-semibold text-slate-100">{e.name}</div>
                <div className="text-[11px] text-slate-500">{new Date(e.start).toLocaleDateString()}{e.end && e.end !== e.start ? ` → ${new Date(e.end).toLocaleDateString()}` : ''}</div>
                {e.note && <p className="text-[11px] text-slate-400">{e.note}</p>}
                <button onClick={() => planEvent(e)} disabled={planning?.name === e.name && !planning?.error} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
                  {planning?.name === e.name && !planning?.error ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Plan campaign
                </button>
              </div>
            ))}
          </div>

          {planning && planning.error && (
            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{planning.error}</div>
          )}

          {planning && !planning.error && !planning.angles && (
            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-3 text-xs text-slate-400 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" /> The Genie is planning this campaign and auto-creating + scheduling 3 posts with AI images right now — give it a minute.
            </div>
          )}

          {planning && !planning.error && planning.angles && (
            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <PanelLabel>Campaign plan — {planning.event}</PanelLabel>
                <button onClick={() => copyText('calendar-plan', JSON.stringify(planning, null, 2))} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5">
                  {copiedId === 'calendar-plan' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} Copy plan
                </button>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider">Campaign angles</span>
                  <ul className="mt-1 space-y-1 text-xs text-slate-300 list-disc list-inside">{planning.angles.map((a) => <li key={a}>{a}</li>)}</ul>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider">Post hooks</span>
                  <ul className="mt-1 space-y-1 text-xs text-slate-300 list-disc list-inside">{planning.posts.map((p) => <li key={p}>{p}</li>)}</ul>
                </div>
              </div>
              <div className="text-xs text-slate-400">
                <span className="font-medium text-slate-300">Email:</span> {planning.email?.[0]}
              </div>
              <div className="grid sm:grid-cols-3 gap-3 text-[11px]">
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3"><span className="text-slate-500 block mb-1">2 weeks before</span>{planning.timeline?.start}</div>
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3"><span className="text-slate-500 block mb-1">1 week before</span>{planning.timeline?.mid}</div>
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3"><span className="text-slate-500 block mb-1">During</span>{planning.timeline?.during}</div>
              </div>

              {planning.implemented && planning.scheduled?.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider">Auto-implemented — queued in scheduler, publishes automatically</span>
                  {planning.scheduled.map((s) => (
                    <div key={s.id} className="bg-slate-950 border border-slate-800 rounded-lg p-3 flex items-start justify-between gap-3">
                      <div className="text-xs text-slate-300 whitespace-pre-wrap">{s.message}</div>
                      <div className="text-right shrink-0 text-[11px] text-slate-400 space-y-1">
                        <div>{new Date(s.scheduledFor).toLocaleString('en-GB')}</div>
                        <div>{s.imageUrl ? 'image attached' : <span className="text-amber-300">no image</span>}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {planning.scheduledError && (
                <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2">Scheduling note: {planning.scheduledError} — the plan above is still ready.</div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}