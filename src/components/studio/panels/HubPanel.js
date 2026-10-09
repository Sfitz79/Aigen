'use client';

import { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Loader2, Boxes, Brain } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

export default function HubPanel() {
  const { hub, loadHub, setActiveTab, copiedId, copyText } = useStudio();
  const onTab = setActiveTab;
  const d = hub.data;
  const Stat = ({ label, value, accent }) => (
    <div className="border border-slate-800 bg-slate-950 rounded-xl p-4">
      <div className="text-[10px] text-slate-500 uppercase tracking-wider">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${accent || 'text-slate-200'}`}>{value}</div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">All your signals in one place — SEO, analytics, market, schedule and brand brain.</p>
        <button onClick={loadHub} disabled={hub.status === 'running'} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
          <RefreshCw className={`w-3.5 h-3.5 ${hub.status === 'running' ? 'animate-spin' : ''}`} /> {hub.status === 'running' ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {hub.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{hub.error}</div>}
      {hub.status === 'running' && <div className="flex items-center gap-3 text-sm text-slate-400"><Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" /> Loading your hub…</div>}

      {d && (
        <>
          <div>
            <PanelLabel>Traffic &amp; search (last 30 days)</PanelLabel>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-2">
              <Stat label="Clicks (GSC)" value={d.gsc ? d.gsc.clicks.toLocaleString() : '—'} />
              <Stat label="Impressions" value={d.gsc ? d.gsc.impressions.toLocaleString() : '—'} />
              <Stat label="Views (GA4)" value={d.ga4 ? d.ga4.views.toLocaleString() : '—'} />
              <Stat label="Sessions" value={d.ga4 ? d.ga4.sessions.toLocaleString() : '—'} />
            </div>
            {!d.gsc && <p className="text-[11px] text-slate-500 mt-2">No Google data yet — open <button onClick={() => onTab('seo')} className="text-[var(--pctg-primary)] hover:text-[#e0313f]">SEO &amp; Analytics</button> and connect Google.</p>}
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <PanelLabel>Ranking monitor — top queries</PanelLabel>
                <button onClick={() => onTab('seo')} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f]">Full overview →</button>
              </div>
              {d.queries?.length > 0 ? (
                <div className="space-y-1.5">
                  {d.queries.slice(0, 8).map((q) => (
                    <div key={q.key} className="flex items-center gap-2 text-xs">
                      <span className="text-slate-300 truncate flex-1" title={q.key}>{q.key}</span>
                      <span className={`font-mono ${q.position <= 3 ? 'text-emerald-300' : q.position <= 10 ? 'text-amber-300' : 'text-slate-400'}`}>{q.position?.toFixed?.(1)}</span>
                      {q.positionDelta != null && (
                        <span className={`font-mono ${q.positionDelta > 0 ? 'text-emerald-400' : q.positionDelta < 0 ? 'text-rose-400' : 'text-slate-500'}`}>
                          {q.positionDelta > 0 ? '▲' : q.positionDelta < 0 ? '▼' : '·'} {Math.abs(q.positionDelta)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">Run the SEO overview to track rank changes.</p>
              )}
            </div>

            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <PanelLabel>Where visitors come from</PanelLabel>
                <button onClick={() => onTab('seo')} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f]">Analytics →</button>
              </div>
              {(d.sources || []).slice(0, 8).length > 0 ? (
                <div className="space-y-1.5">
                  {(d.sources || []).slice(0, 8).map((s) => (
                    <div key={s.key} className="flex items-center gap-2 text-xs">
                      <span className="text-slate-300 w-48 truncate">{s.key}</span>
                      <div className="flex-1 bg-slate-800 rounded h-2 overflow-hidden">
                        <div className="bg-sky-500 h-2" style={{ width: `${(s.sessions / (d.sources[0]?.sessions || 1)) * 100}%` }} />
                      </div>
                      <span className="text-slate-400 font-mono">{s.sessions}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">Source breakdown appears once Google is connected.</p>
              )}
            </div>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <PanelLabel>Upcoming posts</PanelLabel>
                <button onClick={() => onTab('social')} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f]">Social →</button>
              </div>
              {d.nextPosts?.length > 0 ? (
                <div className="space-y-2">
                  {d.nextPosts.map((p) => (
                    <div key={p.id} className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                      <div className="text-xs text-slate-300 truncate">{p.title || p.message || p.scheduledFor}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{new Date(p.scheduledFor).toLocaleString()} · {(p.platforms || []).map((x) => (typeof x === 'string' ? x : x.id)).join(', ')}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">Nothing scheduled. Schedule posts in the Social tab.</p>
              )}
              {d.pendingDrafts > 0 && <p className="text-[11px] text-amber-300">{d.pendingDrafts} draft(s) waiting to be approved in Social.</p>}
            </div>

            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <PanelLabel>Brand brain</PanelLabel>
                <button onClick={() => onTab('brain')} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f]">Learn →</button>
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between"><span className="text-slate-400">Brand brief</span><span className={`font-medium ${d.knowledge?.hasBrief ? 'text-emerald-300' : 'text-amber-300'}`}>{d.knowledge?.hasBrief ? 'Learned ✓' : 'Not yet'}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Marketing samples</span><span className="text-slate-200">{d.knowledge?.rawCount || 0}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Brief generated</span><span className="text-slate-200">{d.knowledge?.generatedAt ? new Date(d.knowledge.generatedAt).toLocaleDateString() : '—'}</span></div>
              </div>
              {!d.knowledge?.hasBrief && <button onClick={() => onTab('brain')} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)]/80 hover:bg-[#e0313f] rounded-md">Pull + learn brand voice</button>}
            </div>

            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <PanelLabel>Market pulse</PanelLabel>
                <button onClick={() => onTab('market')} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f]">Open →</button>
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between"><span className="text-slate-400">Signals pulled</span><span className="text-slate-200">{d.market?.itemCount || 0} items</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Brief</span><span className={`font-medium ${d.market?.briefAt ? 'text-emerald-300' : 'text-amber-300'}`}>{d.market?.briefAt ? 'Ready ✓' : 'Not yet'}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Last pull</span><span className="text-slate-200">{d.market?.briefAt ? new Date(d.market.briefAt).toLocaleDateString() : '—'}</span></div>
              </div>
              {!d.market?.briefAt && <button onClick={() => onTab('market')} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)]/80 hover:bg-[#e0313f] rounded-md">Pull market pulse</button>}
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <PanelLabel>Reactive marketing alerts</PanelLabel>
                <button onClick={() => onTab('alerts')} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f]">Scan &amp; approve →</button>
              </div>
              {d.openAlerts > 0 ? (
                <div className="space-y-2">
                  {(d.recentAlerts || []).map((a) => (
                    <div key={a.id} className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${a.label === 'New hardware launch' ? 'bg-sky-500/20 text-sky-300' : a.label === 'Price / deal' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>{a.label}</span>
                        <span className="text-[10px] text-slate-500">{new Date(a.createdAt).toLocaleString()}</span>
                      </div>
                      <div className="text-xs text-slate-300 mt-1 truncate">{a.title}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">No open alerts. Scan market + competitor feeds to catch launches, restocks and price drops first.</p>
              )}
            </div>

            <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <PanelLabel>Growth calendar</PanelLabel>
                <button onClick={() => onTab('alerts')} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f]">Plan →</button>
              </div>
              {(d.upcomingEvents || []).length > 0 ? (
                <div className="space-y-2">
                  {(d.upcomingEvents || []).map((e) => (
                    <div key={e.name} className="bg-slate-950 border border-slate-800 rounded-lg p-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs text-slate-300">{e.name}</div>
                        <div className="text-[11px] text-slate-500">{new Date(e.start).toLocaleDateString()}</div>
                      </div>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${e.type === 'sale' ? 'bg-emerald-500/20 text-emerald-300' : e.type === 'hardware' ? 'bg-sky-500/20 text-sky-300' : 'bg-violet-500/20 text-violet-300'}`}>{e.daysUntil >= 0 ? `in ${e.daysUntil}d` : 'now'}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">Plan around sales, hardware launches and seasonal demand.</p>
              )}
            </div>
          </div>

          <PcpitstopPanel />
        </>
      )}
    </div>
  );
}

function PcpitstopPanel() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [modelIntel, setModelIntel] = useState(null);
  const [reviewInfo, setReviewInfo] = useState(null);
  const [intelBusy, setIntelBusy] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [progress, setProgress] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await (await fetch('/api/pcpitstop/status', { cache: 'no-store' })).json();
      setData(d);
    } catch {}
    try {
      const mi = await (await fetch('/api/knowledge/models', { cache: 'no-store' })).json();
      setModelIntel(mi);
    } catch {}
    try {
      const rv = await (await fetch('/api/review', { cache: 'no-store' })).json();
      setReviewInfo(rv);
    } catch {}
  }, []);

  useEffect(() => { load(); }, [load]);

  const post = async (url, payload = {}) => {
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const d = await res.json().catch(() => ({}));
      if (d.ok === false) setMsg(`⚠️ ${d.error || 'failed'}`);
      else if (d.appliedCount != null) setMsg(`✓ ${d.appliedCount} improvement(s) applied`);
      else if (d.report?.suggestions?.length != null) setMsg(`✓ Proofing run — ${d.report.suggestions.length} suggestion(s)`);
      else if (d.suggestions?.length != null) setMsg(`✓ App review — ${d.suggestions.length} suggestion(s) queued${d.applied?.appliedCount ? `, ${d.applied.appliedCount} auto-applied` : ''}`);
      else if (d.modelCount != null) setMsg(`✓ Model knowledge refreshed — ${d.distill?.added || 0} new, ${d.modelCount} total`);
      else setMsg('✓ Done');
      await load();
    } catch (err) {
      setMsg(`⚠️ ${String(err?.message || err)}`);
    } finally {
      setBusy(false);
    }
  };

  const runReview = async () => {
    setReviewBusy(true);
    setProgress({ label: 'Scanning routes, modules and live health checks', value: 25 });
    setMsg('');
    try {
      setProgress({ label: 'Proofing functionality, usability and data integrity', value: 65 });
      const res = await fetch('/api/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: 'report' }) });
      const d = await res.json().catch(() => ({}));
      if (d.ok === false) setMsg(`⚠️ ${d.error || 'failed'}`);
      else setMsg(`✓ App review — ${d.suggestions?.length || 0} suggestion(s) queued, ${d.applied?.appliedCount || 0} auto-applied`);
      await load();
    } catch (err) {
      setMsg(`⚠️ ${String(err?.message || err)}`);
    } finally {
      setProgress(null);
      setReviewBusy(false);
    }
  };

  const updateIntel = async () => {
    setIntelBusy(true);
    setProgress({ label: 'Fetching current model information from configured online sources', value: 25 });
    setMsg('');
    try {
      setProgress({ label: 'Normalising sources and updating the Genie knowledgebase', value: 70 });
      const res = await fetch('/api/knowledge/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      const d = await res.json().catch(() => ({}));
      if (d.ok === false) setMsg(`⚠️ ${d.error || 'failed'}`);
      else setMsg(`✓ Model knowledge refreshed — ${d.distill?.added || 0} new, ${d.distill?.updated || 0} updated, ${d.modelCount || 0} total (${d.fetched || 0} online sources)`);
      await load();
    } catch (err) {
      setMsg(`⚠️ ${String(err?.message || err)}`);
    } finally {
      setProgress(null);
      setIntelBusy(false);
    }
  };

  const pending = (data?.improvements || []).filter((i) => i.status === 'pending');
  const applied = data?.state?.applied || [];
  const latest = data?.reports?.[0];
  const mode = data?.state?.autoApply || 'low';

  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap">
        <div>
          <PanelLabel>Genie &amp; App Update</PanelLabel>
          <p className="text-[11px] text-slate-500 mt-1">Community proofing and self-improvement loop: verifies every module, checks app health, applies approved low-risk changes with backup + health-check + rollback, and auto-runs on a schedule.</p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button onClick={updateIntel} disabled={intelBusy} className="px-3 py-1.5 bg-sky-700/80 hover:bg-sky-600 rounded-md text-xs font-medium flex items-center gap-1.5 disabled:opacity-50" title="Fetch the latest LLM model catalogues from online sources and distil them into the Genie's knowledgebase">
            {intelBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Boxes className="w-3.5 h-3.5" />} Update model knowledge
          </button>
          <button onClick={runReview} disabled={reviewBusy} className="px-3 py-1.5 bg-violet-700/80 hover:bg-violet-600 rounded-md text-xs font-medium flex items-center gap-1.5 disabled:opacity-50" title="Genie self-review: functionality, performance, usability & navigation → queues safe code improvements">
            {reviewBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />} Run app review
          </button>
          <select value={mode} onChange={(e) => post('/api/pcpitstop/settings', { autoApply: e.target.value })}
            disabled={busy} className="bg-slate-950 border border-slate-800 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
            <option value="off">Auto-apply: off</option>
            <option value="low">Auto-apply: low risk</option>
            <option value="all">Auto-apply: all</option>
          </select>
          <button onClick={() => post('/api/pcpitstop/run', { suggest: true })} disabled={busy} className="px-3 py-1.5 bg-[var(--pctg-primary)]/80 hover:bg-[#e0313f] rounded-md text-xs font-medium flex items-center gap-1.5 disabled:opacity-50">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Run proofing
          </button>
          <button onClick={() => post('/api/pcpitstop/apply-all')} disabled={busy || pending.length === 0} className="px-3 py-1.5 bg-emerald-600/80 hover:bg-emerald-500 rounded-md text-xs font-medium disabled:opacity-50">
            Apply low-risk ({pending.length})
          </button>
        </div>
      </div>
      {msg && <div className="px-5 py-2 border-b border-slate-800 text-xs text-[#b6e0ff]">{msg}</div>}
      {progress && (
        <div className="px-5 py-3 border-b border-slate-800 bg-[var(--pctg-primary)]/10">
          <div className="flex items-center justify-between text-xs text-[#b6e0ff]"><span>{progress.label}</span><span>{progress.value}%</span></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-[var(--pctg-primary)] transition-all duration-500" style={{ width: `${progress.value}%` }} /></div>
        </div>
      )}
      <div className="p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Boxes className="w-3 h-3" /> LLM model knowledge (auto-updated)</div>
            <div className="text-lg font-bold text-slate-200 mt-0.5">{modelIntel?.modelCount || 0} models</div>
            {modelIntel?.providers?.length > 0 && <div className="text-[11px] text-slate-400 mt-0.5 truncate">{modelIntel.providers.join(' · ')}</div>}
            <div className="text-[11px] text-slate-500 mt-1">
              {modelIntel?.lastRefreshAt ? `Refreshed ${new Date(modelIntel.lastRefreshAt).toLocaleString()}` : 'No refresh yet'} · {modelIntel?.sources || 0} sources
              {modelIntel?.lastDistill?.error ? ` · distill ⚠` : ''}
            </div>
            <p className="text-[10px] text-slate-400 mt-1">Powering why the Genie can recommend the right LLM/model for any job. Auto-refreshes from online sources; hit "Update model knowledge" to force it now.</p>
          </div>
          <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Brain className="w-3 h-3" /> Genie app self-review</div>
            <div className="text-lg font-bold text-slate-200 mt-0.5">{reviewInfo?.lastReview ? `${reviewInfo.lastReview.suggestionCount} suggestion(s)` : 'Not run yet'}</div>
            {reviewInfo?.lastReview && (
              <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                {reviewInfo.lastReview.healthSummary} · {reviewInfo.lastReview.routes} routes · {reviewInfo.lastReview.suggestionCount} queued
              </div>
            )}
            <div className="text-[11px] text-slate-500 mt-1">
              {reviewInfo?.lastReview?.at ? `Reviewed ${new Date(reviewInfo.lastReview.at).toLocaleString()}` : 'Reviews functionality, performance, usability & navigation'}
            </div>
            <p className="text-[10px] text-slate-400 mt-1">Suggests safe code changes with backup + health-check + rollback protection, then auto-applies approved low-risk fixes on the schedule.</p>
          </div>
        </div>
        {latest && (
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <div className="text-[10px] text-slate-500 uppercase tracking-wider">Last proofing</div>
              <div className="text-lg font-bold text-slate-200 mt-0.5">{latest.healthSummary}</div>
              <div className="text-[11px] text-slate-500">{latest.runAt ? new Date(latest.runAt).toLocaleString() : ''}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <div className="text-[10px] text-slate-500 uppercase tracking-wider">Pending improvements</div>
              <div className="text-lg font-bold text-slate-200 mt-0.5">{pending.length}</div>
              <div className="text-[11px] text-slate-500">{applied.length} applied so far</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
              <div className="text-[10px] text-slate-500 uppercase tracking-wider">Data gaps found</div>
              <div className="text-lg font-bold text-slate-200 mt-0.5">{latest.gaps?.length || 0}</div>
              <div className="text-[11px] text-slate-500">accuracy items to fix</div>
            </div>
          </div>
        )}
        {latest?.failed?.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">Failing checks</div>
            {latest.failed.map((f) => (
              <div key={f.name} className="flex items-start gap-2 text-xs">
                <span className="text-rose-400 mt-0.5">✕</span>
                <span className="text-slate-300">{f.name} <span className="text-slate-500">— {f.detail}</span></span>
              </div>
            ))}
          </div>
        )}
        {latest?.gaps?.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">Accuracy / data gaps</div>
            {latest.gaps.map((g, i) => (
              <div key={i} className="flex items-start gap-2 text-xs text-amber-300/90"><span className="mt-0.5">●</span>{g}</div>
            ))}
          </div>
        )}
        {pending.length > 0 && (
          <div className="space-y-2">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">Improvement suggestions (Genie → apply → self-test → rollback if health drops)</div>
            {pending.map((im) => (
              <div key={im.id} className="bg-slate-950 border border-slate-800 rounded-lg p-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-200 font-medium">{im.title}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{im.module} · effort {im.effort} · risk <span className={im.risk === 'low' ? 'text-emerald-300' : im.risk === 'medium' ? 'text-amber-300' : 'text-rose-300'}>{im.risk}</span></div>
                  {im.detail && <div className="text-[11px] text-slate-400 mt-1">{im.detail}</div>}
                </div>
                <button onClick={() => post('/api/pcpitstop/apply', { id: im.id })} disabled={busy} className="shrink-0 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded-md text-[11px] disabled:opacity-50">
                  Apply
                </button>
              </div>
            ))}
          </div>
        )}
        {pending.length === 0 && !latest && (
          <p className="text-[11px] text-slate-500">No proofing run yet — hit "Run proofing" to generate the first report and improvement suggestions.</p>
        )}
      </div>
    </div>
  );
}
