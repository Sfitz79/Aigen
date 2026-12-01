'use client';

import { useState, useEffect, useCallback } from 'react';
import { Loader2, RefreshCw, ExternalLink, X, Wand2, Plus, FileSpreadsheet, Megaphone, Sparkles } from 'lucide-react';
import { PanelLabel, CopyBtn, RunCard } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

export default function BuildPanel() {
  const { backend, settings, builds, activeBuild, setActiveBuild, computeBuildTotal, buildPartsText, makeMockup, downloadBuildCsv, publishBuild, buildMarket, marketThisBuild, assetUrl, copiedId, copyText, runs, cancelRun, setActiveTab } = useStudio();
  const builderUrlOverride = settings.pcBuilderUrl;
  const visibleRuns = runs.filter((r) => r.meta?.buildId);
  const onMarketTab = () => setActiveTab('marketing');
  const [tab, setTab] = useState('builder');
  const [buildKind, setBuildKind] = useState('ad');
  const [publishState, setPublishState] = useState({ status: 'idle', error: '' });
  const [builderUrl, setBuilderUrl] = useState('');
  const [builderFallback, setBuilderFallback] = useState(false);
  const [builderMode, setBuilderMode] = useState('external');
  const [localReady, setLocalReady] = useState(null);
  const [localInfo, setLocalInfo] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  const builderPrimary = builderUrlOverride || backend.pcBuilderUrl || 'https://pctechguy.app/builder';
  const builderFallbackUrl = backend.pcBuilderFallbackUrl || 'https://pctechguy.app/builder';
  const useLocal = builderMode === 'local' && localReady === true;
  const localVersion = localInfo?.buildInfo?.version || null;
  const localOutdated = !!(localInfo && localVersion && localInfo.upToDate === false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/builder/status', { cache: 'no-store' });
        const d = await res.json().catch(() => ({}));
        if (!alive) return;
        setLocalInfo(d || null);
        setLocalReady(!!(d && d.embedded));
      } catch {
        if (alive) setLocalReady(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const syncBuilder = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncMsg('');
    try {
      const res = await fetch('/api/builder/sync', { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) {
        setSyncMsg(`⚠️ Sync failed: ${d.error || 'unknown error'}`);
      } else {
        setSyncMsg(`✓ Synced to v${d.version} — reloading embedded copy`);
        const s = await fetch('/api/builder/status', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
        setLocalInfo(s || {});
        setLocalReady(!!(s && s.embedded));
      }
    } catch (err) {
      setSyncMsg(`⚠️ ${String(err?.message || err)}`);
    } finally {
      setSyncing(false);
    }
  };

  const probeBuilder = useCallback(async (primary) => {
    if (!primary || primary === builderFallbackUrl) {
      setBuilderUrl(builderFallbackUrl);
      setBuilderFallback(primary !== builderFallbackUrl);
      return;
    }
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 6000);
      await fetch(primary, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
      clearTimeout(t);
      setBuilderUrl(primary);
      setBuilderFallback(false);
    } catch {
      setBuilderUrl(builderFallbackUrl);
      setBuilderFallback(true);
    }
  }, [builderFallbackUrl]);

  useEffect(() => {
    if (builderPrimary) probeBuilder(builderPrimary);
  }, [builderPrimary, probeBuilder]);

  useEffect(() => {
    setPublishState({ status: 'idle', error: '' });
  }, [activeBuild?.id]);

  const publishCurrent = async (b) => {
    if (!b) return null;
    setPublishState({ status: 'running', error: '' });
    const res = await publishBuild(b);
    if (res.error) { setPublishState({ status: 'error', error: res.error }); return null; }
    setPublishState({ status: 'done', error: '' });
    return res.data;
  };

  const publishAndMarket = async () => {
    const published = await publishCurrent(activeBuild);
    if (!published) return;
    marketThisBuild({ ...activeBuild, productName: published.productName, sku: published.sku, headline: published.headline, description: published.description }, buildKind);
  };

  return (
    <div className="space-y-6">
      <div className="flex gap-2">
        {[{ id: 'builder', label: 'Embedded builder' }, { id: 'builds', label: `Imported builds (${builds.length})` }, { id: 'marketing', label: 'Marketing' }].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${tab === t.id ? 'bg-[var(--pctg-primary)] border-[var(--pctg-primary)] text-white' : 'border-slate-700 text-slate-400 hover:border-slate-500'}`}>{t.label}</button>
        ))}
      </div>

      {tab === 'builder' && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {useLocal && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full border whitespace-nowrap ${localOutdated ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'}`}>
                  embedded {localVersion ? `v${localVersion}` : ''}{localOutdated ? ' · update available' : ''}
                </span>
              )}
              {!useLocal && builderFallback && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--pctg-primary)]/20 text-[#8ecbff] border border-[var(--pctg-primary)]/30 whitespace-nowrap">live site</span>
              )}
              <span className="text-xs text-slate-400 truncate">Build a PC here — it syncs into "Imported builds" automatically</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button onClick={syncBuilder} disabled={syncing} className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1 disabled:opacity-50">
                {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} {syncing ? 'Syncing…' : 'Sync latest build'}
              </button>
              {useLocal ? (
                <button onClick={() => { setBuilderMode('external'); probeBuilder(builderPrimary); }} className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1">
                  <ExternalLink className="w-3.5 h-3.5" /> Use live site
                </button>
              ) : (
                <button onClick={() => setBuilderMode('auto')} className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1">
                  <RefreshCw className="w-3.5 h-3.5" /> Use embedded copy
                </button>
              )}
              {(useLocal || builderUrl || builderPrimary) && (
                <a href={useLocal ? '/builder/index.html' : (builderUrl || builderPrimary)} target="_blank" rel="noreferrer" className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1">
                  <ExternalLink className="w-3.5 h-3.5" /> Open fullscreen
                </a>
              )}
            </div>
          </div>
          {syncMsg && (
            <div className={`px-4 py-2 border-b text-xs ${syncMsg.startsWith('⚠️') ? 'bg-rose-500/10 border-rose-500/20 text-rose-300' : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'}`}>
              {syncMsg}
            </div>
          )}
          {!useLocal && (
            <div className="px-4 py-2 bg-[var(--pctg-primary)]/10 border-b border-[var(--pctg-primary)]/20 text-xs text-[#b6e0ff]">
              Showing the live site at <span className="font-mono">{builderUrl || builderPrimary}</span> — switch back to the embedded copy to use the bundled latest build.
            </div>
          )}
          {useLocal ? (
            localReady ? (
              <iframe key="/builder/index.html" src="/builder/index.html" title="PC Builder (embedded)" className="w-full h-[70vh] bg-white" />
            ) : (
              <div className="w-full h-[70vh] bg-slate-950 flex flex-col items-center justify-center gap-3 text-sm text-slate-500">
                <p>No embedded build found. Sync the latest pc-builder build to enable the embedded copy.</p>
                <button onClick={syncBuilder} disabled={syncing} className="px-4 py-2 rounded-lg bg-[var(--pctg-primary)] text-white text-sm font-medium flex items-center gap-2 disabled:opacity-50">
                  {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} {syncing ? 'Building…' : 'Sync latest build'}
                </button>
              </div>
            )
          ) : (
            builderUrl ? (
              <iframe key={builderUrl} src={builderUrl} title="PC Builder (live)" className="w-full h-[70vh] bg-white" onError={() => { if (!builderFallback) { setBuilderUrl(builderFallbackUrl); setBuilderFallback(true); } }} />
            ) : (
              <div className="w-full h-[70vh] bg-slate-950 flex items-center justify-center text-sm text-slate-500">Checking builder…</div>
            )
          )}
        </div>
      )}

      {tab === 'builds' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <PanelLabel>Your builds</PanelLabel>
              {activeBuild && <button onClick={() => setActiveBuild(null)} className="text-xs text-slate-500 hover:text-slate-300 flex items-center gap-1"><X className="w-3 h-3" /> Clear selection</button>}
            </div>
            {builds.length === 0 && <p className="text-sm text-slate-500 py-6 text-center">No builds yet. Design one in the embedded builder above.</p>}
            {builds.map((b) => (
              <button key={b.id} onClick={() => setActiveBuild(b)}
                className={`w-full text-left rounded-lg border p-3 transition-colors ${activeBuild?.id === b.id ? 'border-[var(--pctg-primary)] bg-[var(--pctg-primary)]/10' : 'border-slate-800 bg-slate-950 hover:border-slate-600'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-slate-200 font-medium truncate">{b.name}</span>
                  <span className="text-sm text-emerald-400 font-semibold">£{computeBuildTotal(b)}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1 line-clamp-1">{b.description || (b.selections ? Object.keys(b.selections).length + ' components' : '')}</div>
              </button>
            ))}
          </div>

          <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4 space-y-4">
            <PanelLabel>Build actions</PanelLabel>
            {!activeBuild ? (
              <p className="text-sm text-slate-500 text-center py-10">Select a build to see parts and marketing actions.</p>
            ) : (
              <>
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-slate-200">{activeBuild.name}</h3>
                    <span className="text-lg text-emerald-400 font-bold">£{computeBuildTotal(activeBuild)}</span>
                  </div>
                  <pre className="text-[11px] text-slate-400 whitespace-pre-wrap mt-2 bg-slate-950 rounded-lg p-3 max-h-40 overflow-y-auto">{buildPartsText(activeBuild)}</pre>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <button onClick={() => makeMockup(activeBuild)} className="w-full px-4 py-2.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-sm font-medium flex items-center gap-2 justify-center"><Wand2 className="w-4 h-4" /> Generate visual mockup + price poster</button>
                  <button onClick={() => publishCurrent(activeBuild)} disabled={publishState.status === 'running'} className="w-full px-4 py-2.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm flex items-center gap-2 justify-center disabled:opacity-50">
                    {publishState.status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Generate PCTG name + SKU and add to catalog CSV
                  </button>
                  <button onClick={() => downloadBuildCsv(activeBuild)} className="w-full px-4 py-2.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm flex items-center gap-2 justify-center"><FileSpreadsheet className="w-4 h-4" /> Download website CSV</button>
                  <button onClick={onMarketTab} className="w-full px-4 py-2.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm flex items-center gap-2 justify-center"><Megaphone className="w-4 h-4" /> Open marketing suite with this build</button>
                </div>
                {publishState.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{publishState.error}</div>}
                {(activeBuild?.sku || publishState.status === 'done') && (
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-400">Published to catalog</span>
                      <a href={activeBuild?.catalogUrl || '/catalog/pctg-catalog.csv'} target="_blank" rel="noreferrer" className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> View CSV</a>
                    </div>
                    <div className="text-sm text-slate-200 font-medium">{activeBuild?.productName || activeBuild?.name}</div>
                    <div className="text-[11px] font-mono text-emerald-300">{activeBuild?.sku}</div>
                    {activeBuild?.headline && <div className="text-[11px] text-slate-400">{activeBuild.headline}</div>}
                  </div>
                )}
                <div className="flex items-center gap-2 text-xs">
                  <select value={buildKind} onChange={(e) => setBuildKind(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none">
                    {['ad', 'social', 'blog', 'product', 'seo'].map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                  <button onClick={publishAndMarket} disabled={buildMarket.status === 'running' || publishState.status === 'running'} className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md text-xs" title="Generates the PCTG name + SKU, adds the build to the catalog CSV, then writes the marketing content">
                    {buildMarket.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin inline" /> : <Sparkles className="w-3.5 h-3.5 inline" />} Publish + market this build
                  </button>
                </div>
                {buildMarket.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{buildMarket.error}</div>}
                {buildMarket.text && (
                  <div className="bg-slate-950 rounded-lg p-3">
                    <pre className="whitespace-pre-wrap text-xs text-slate-300 max-h-60 overflow-y-auto">{buildMarket.text}</pre>
                    <div className="flex gap-3 mt-2"><CopyBtn id="build-market" text={buildMarket.text} copiedId={copiedId} onCopy={copyText} /></div>
                  </div>
                )}
              </>
            )}
            {visibleRuns.length > 0 && (
              <div className="space-y-3 border-t border-slate-800 pt-3">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider">Mockups</span>
                {visibleRuns.map((r) => <RunCard key={r.id} run={r} assetUrl={assetUrl} copiedId={copiedId} onCopy={copyText} onCancel={cancelRun} />)}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'marketing' && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 text-sm text-slate-400">
          Go to the <span className="text-slate-200 font-medium">Marketing Suite</span> tab to write ads, social posts, blogs and SEO packs for your builds. From a build you can also jump straight to video adverts in the Advert Studio.
          <div className="mt-3 flex gap-3">
            <button onClick={onMarketTab} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-sm font-medium">Open Marketing Suite</button>
            <button onClick={() => setTab('builds')} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm">Back to builds</button>
          </div>
        </div>
      )}
    </div>
  );
}
