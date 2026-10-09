'use client';

import { useState, useEffect } from 'react';
import { RefreshCw, Heart, MessageCircle, Share2, ExternalLink, Link2, Globe, Trash2, ChevronDown, ChevronRight, Trophy, Check, Eye, Sparkles } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

export default function CompetitorsPanel() {
  const { copiedId, copyText, setActiveTab } = useStudio();
  const [sources, setSources] = useState([]);
  const [srcName, setSrcName] = useState('');
  const [srcRef, setSrcRef] = useState('');
  const [srcType, setSrcType] = useState('web');
  const [srcMsg, setSrcMsg] = useState({ status: 'idle', text: '' });
  const [data, setData] = useState(null);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState({});

  const loadSources = async () => {
    try {
      const d = await (await fetch('/api/competitor/sources')).json();
      setSources(d.sources || []);
    } catch {}
  };

  const loadStats = async (live) => {
    setFetching(true);
    setError('');
    try {
      const d = await (await fetch(`/api/competitor/stats${live ? '?refresh=1' : ''}`)).json();
      if (d.error) setError(d.error);
      else setData(d);
    } catch (err) { setError(String(err?.message || err)); }
    setFetching(false);
  };

  useEffect(() => {
    loadSources();
    loadStats(false);
  }, []);

  const addSource = async () => {
    setSrcMsg({ status: 'running', text: '' });
    try {
      const d = await (await fetch('/api/competitor/sources', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: srcName, type: srcType, ref: srcRef }) })).json();
      if (d.error) setSrcMsg({ status: 'error', text: d.error });
      else { setSources(d.sources || []); setSrcMsg({ status: 'done', text: 'Source added — refresh to pull its latest posts.' }); setSrcName(''); setSrcRef(''); }
    } catch (err) { setSrcMsg({ status: 'error', text: String(err?.message || err) }); }
  };

  const removeSource = async (id) => {
    try {
      const d = await (await fetch(`/api/competitor/sources?id=${encodeURIComponent(id)}`, { method: 'DELETE' })).json();
      setSources(d.sources || []);
    } catch {}
  };

  const toggleExpanded = (id) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  const totals = data?.totals;
  const leader = data?.leader;
  const noEngagementYet = totals && totals.posts30 > 0 && totals.engagement30 === 0;

  const itemsBySource = {};
  for (const it of data?.items || []) {
    (itemsBySource[it.source] = itemsBySource[it.source] || []).push(it);
  }

  const typeLabel = { facebook: 'Facebook', rss: 'RSS feed', web: 'Website' };
  const siteLink = (s) => (s.type === 'facebook' ? s.pageLink || (s.ref ? `https://www.facebook.com/${s.ref}` : '') : s.ref || '');

  const Metric = ({ label, value }) => (
    <div>
      <div className="text-lg font-semibold text-slate-100">{value}</div>
      <div className="text-[10px] text-slate-500 uppercase tracking-wider">{label}</div>
    </div>
  );

  const StatCard = ({ label, value, sub }) => (
    <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4">
      <div className="text-[10px] text-slate-500 uppercase tracking-wider">{label}</div>
      <div className="text-2xl font-bold text-[var(--pctg-primary)] mt-1">{value}</div>
      {sub && <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );

  const Eng = ({ it }) => {
    const show = it.reactions != null || it.comments != null || it.shares != null;
    if (!show) return null;
    const n = (v) => (Number(v) || 0).toLocaleString();
    return (
      <span className="flex items-center gap-2 text-[10px] text-slate-500">
        <span className="flex items-center gap-0.5"><Heart className="w-3 h-3 text-rose-400" />{n(it.reactions)}</span>
        <span className="flex items-center gap-0.5"><MessageCircle className="w-3 h-3 text-sky-400" />{n(it.comments)}</span>
        <span className="flex items-center gap-0.5"><Share2 className="w-3 h-3 text-emerald-400" />{n(it.shares)}</span>
      </span>
    );
  };

  const PreviewCard = ({ it }) => (
    <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 group">
      <div className="flex items-center gap-2 text-[10px] text-slate-500 flex-wrap">
        <span className="text-[var(--pctg-primary)] uppercase tracking-wider">{it.source}</span>
        <span className={it.type === 'facebook' ? 'text-sky-400' : it.type === 'web' ? 'text-emerald-400' : ''}>{it.type}</span>
        <span>{it.pubDate ? new Date(it.pubDate).toLocaleString() : ''}</span>
        <div className="flex-1" />
        <Eng it={it} />
      </div>
      {it.link
        ? <a href={it.link} target="_blank" rel="noreferrer" className="block text-sm text-slate-200 mt-1 font-medium line-clamp-2 hover:text-[var(--pctg-primary)]">{it.title}</a>
        : <div className="text-sm text-slate-200 mt-1 font-medium line-clamp-2">{it.title}</div>}
      {it.snippet && <p className="text-xs text-slate-500 line-clamp-2 mt-1">{it.snippet}</p>}
      {it.link && (
        <div className="flex items-center gap-2 mt-1.5">
          <a href={it.link} target="_blank" rel="noreferrer" className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f] inline-flex items-center gap-1"><ExternalLink className="w-3 h-3" /> Open post</a>
          <button onClick={() => copyText(`cp-${it.link}`, it.link)} className="text-[11px] text-slate-500 hover:text-slate-300 inline-flex items-center gap-1">
            {copiedId === `cp-${it.link}` ? <Check className="w-3 h-3" /> : <Link2 className="w-3 h-3" />} {copiedId === `cp-${it.link}` ? 'Copied' : 'Copy link'}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <PanelLabel>Competitors to watch</PanelLabel>
          <button onClick={async () => { await fetch('/api/competitor/fetch').catch(() => {}); loadStats(true); }} disabled={fetching} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin' : ''}`} /> {fetching ? 'Refreshing…' : 'Fetch + refresh stats'}
          </button>
        </div>
        <div className="grid sm:grid-cols-[1fr_2fr_auto_auto] gap-2">
          <input value={srcName} onChange={(e) => setSrcName(e.target.value)} placeholder="Competitor name" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <input value={srcRef} onChange={(e) => setSrcRef(e.target.value)} placeholder="Website URL, RSS feed URL, or Facebook page ID" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <select value={srcType} onChange={(e) => setSrcType(e.target.value)} className="bg-slate-950 border border-slate-800 rounded-md px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
            <option value="web">Website</option>
            <option value="rss">RSS feed</option>
            <option value="facebook">Facebook page</option>
          </select>
          <button onClick={addSource} disabled={!srcName.trim() || !srcRef.trim()} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md text-xs font-medium disabled:opacity-50">Add source</button>
        </div>
        {srcMsg.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{srcMsg.text}</div>}
        {srcMsg.status === 'done' && <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-2">{srcMsg.text}</div>}
        {data?.needsFbToken && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2">Facebook monitoring needs a token — connect Facebook on the Social tab or add your user token in Settings.</div>}
        {sources.length === 0 && <p className="text-[11px] text-slate-500">Add the competitors you want to watch. For a website, paste their homepage URL (their feed or recent products will be picked up automatically). For Facebook, use their page's numeric ID and a Facebook token.</p>}
        {sources.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {sources.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-full pl-3 pr-1.5 py-1 text-xs text-slate-300">
                {s.name} <span className="text-slate-400">({typeLabel[s.type] || s.type})</span>
                {siteLink(s) && <a href={siteLink(s)} target="_blank" rel="noreferrer" className="text-slate-500 hover:text-[var(--pctg-primary)]"><Globe className="w-3 h-3" /></a>}
                <button onClick={() => removeSource(s.id)} className="text-slate-500 hover:text-rose-400"><Trash2 className="w-3 h-3" /></button>
              </span>
            ))}
          </div>
        )}
      </div>

      {error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{error}</div>}

      {totals && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label="Competitors" value={totals.competitors} sub="sources watched" />
          <StatCard label="Posts · last 30d" value={totals.posts30} sub={`${totals.posts} tracked overall`} />
          <StatCard label="Engagement · 30d" value={totals.engagement30.toLocaleString()} sub="reactions + comments + shares" />
          <StatCard label="Avg engagement / post" value={totals.avgPerPost.toLocaleString()} sub={leader ? `Leader: ${leader.name}` : ''} />
        </div>
      )}

      {noEngagementYet && <div className="text-xs text-slate-500 bg-slate-900/40 border border-slate-800 rounded-lg p-3">Engagement is empty — hit &quot;Fetch + refresh stats&quot; once so Facebook post reactions, comments and shares are captured.</div>}

      <div className="space-y-2">
        <PanelLabel>Competitor list</PanelLabel>
        {(data?.sources || []).map((s) => {
          const open = !!expanded[s.id];
          const posts = itemsBySource[s.name] || [];
          const sl = siteLink(s);
          return (
            <div key={s.id} className="border border-slate-800 bg-slate-900/50 rounded-xl overflow-hidden">
              <div onClick={() => toggleExpanded(s.id)} className="w-full flex items-center gap-2 px-5 py-3 text-left hover:bg-slate-900/60 cursor-pointer">
                <span className="text-slate-400">{open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</span>
                <span className="text-sm font-medium text-slate-200">{s.pageName || s.name}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded uppercase bg-slate-800 text-slate-400">{typeLabel[s.type] || s.type}</span>
                {s.type === 'facebook' && s.fans != null && <span className="text-[10px] text-slate-500">{Number(s.fans).toLocaleString()} fans</span>}
                <div className="flex-1" />
                {s.lastPost && <span className="text-[10px] text-slate-500 hidden sm:inline">Last post {new Date(s.lastPost).toLocaleDateString()}</span>}
                {sl && <a href={sl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--pctg-primary)]/10" title="Open site"><Globe className="w-3.5 h-3.5" /> <span className="hidden lg:inline">Site</span></a>}
                <button type="button" onClick={(e) => { e.stopPropagation(); setActiveTab('trends'); }} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--pctg-primary)]/10" title="Draft a reaction post from their recent activity"><Sparkles className="w-3 h-3" /> <span className="hidden lg:inline">React</span></button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-5 pb-3 text-center">
                <Metric label="Posts 30d" value={s.posts30} />
                <Metric label="Eng. 30d" value={s.engagement30.toLocaleString()} />
                <Metric label="Avg / post" value={s.avgEngagement.toLocaleString()} />
                <Metric label="Total" value={s.posts} />
              </div>
              {s.topPost && (
                <div className="mx-5 mb-3 bg-slate-950 border border-slate-800 rounded-lg p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center gap-1"><Trophy className="w-3 h-3 text-amber-400" /> Top post</span>
                    <span className="text-[10px] text-emerald-300">{s.topPost.engagement.toLocaleString()} total</span>
                  </div>
                  <p className="text-xs text-slate-300 mt-1 line-clamp-2">{s.topPost.title}</p>
                  {s.topPost.link && <a href={s.topPost.link} target="_blank" rel="noreferrer" className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f] mt-1 inline-flex items-center gap-1"><ExternalLink className="w-3 h-3" /> Open post</a>}
                </div>
              )}
              {open && (
                <div className="px-5 pb-4">
                  {posts.length > 0 ? (
                    <div className="space-y-2">
                      {posts.slice(0, 5).map((it) => <PreviewCard key={it.link} it={it} />)}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500 bg-slate-950 border border-dashed border-slate-700 rounded-lg p-3">No posts fetched for this source yet — hit &quot;Fetch + refresh stats&quot; above to pull its latest activity.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {sources.length > 0 && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-3">
          <div className="flex items-center justify-between">
            <PanelLabel>Latest posts &amp; feeds ({data?.items?.length || 0})</PanelLabel>
            <span className="text-[11px] text-slate-500">click the <Eye className="w-3 h-3 inline" /> icon to expand a competitor above</span>
          </div>
          <div className="space-y-2">
            {(data?.items || []).map((it) => <PreviewCard key={it.link} it={it} />)}
          </div>
          {data?.items?.length === 0 && <p className="text-[11px] text-slate-500">No posts fetched yet — hit &quot;Fetch + refresh stats&quot; above.</p>}
        </div>
      )}
    </div>
  );
}