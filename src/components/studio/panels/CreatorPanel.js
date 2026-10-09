'use client';

import { useState, useEffect } from 'react';
import { RefreshCw, Loader2, Share2, Check, Copy, ExternalLink, MonitorPlay } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const ms = Date.now() - new Date(dateStr).getTime();
  const days = Math.floor(ms / 86400000);
  if (days < 1) return 'today';
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  return `${Math.floor(days / 7)}w ago`;
}

export default function CreatorPanel() {
  const { jumpToSocial, copiedId, copyText } = useStudio();
  const [items, setItems] = useState([]);
  const [creators, setCreators] = useState([]);
  const [fetchedAt, setFetchedAt] = useState(null);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState('');
  const [draftItem, setDraftItem] = useState(null);
  const [draftText, setDraftText] = useState('');
  const [generating, setGenerating] = useState(null);
  const [genError, setGenError] = useState('');
  const [angle, setAngle] = useState('share');

  useEffect(() => {
    refresh(true);
  }, []);

  const refresh = async (live) => {
    setFetching(true);
    setError('');
    setDraftItem(null);
    setDraftText('');
    try {
      const d = await (await fetch(`/api/creator-feed${live ? '' : '?cache=1'}`)).json();
      if (d.error) setError(d.error);
      else {
        setItems(d.items || []);
        setCreators(d.creators || []);
        setFetchedAt(d.fetchedAt || null);
      }
    } catch (err) { setError(String(err?.message || err)); }
    setFetching(false);
  };

  const openDraft = async (item) => {
    setGenerating(item.link);
    setGenError('');
    setDraftItem(item);
    try {
      const d = await (await fetch('/api/creator-feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item, angle }),
      })).json();
      if (d.error) { setGenError(d.error); setDraftItem(null); }
      else setDraftText(d.draft || '');
    } catch (err) { setGenError(String(err?.message || err)); setDraftItem(null); }
    setGenerating(null);
  };

  const sendToSocial = () => {
    if (!draftText.trim()) return;
    jumpToSocial(draftText);
  };

  return (
    <div className="space-y-6">
      {/* Header + sources */}
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <PanelLabel>Creator feeds — curate &amp; repost with credit</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">Pulls the latest uploads from UK tech YouTube channels via public RSS. Each repost includes a full credit + link to the original video (fair dealing: commentary &amp; reaction sharing). Never reuses their footage or thumbnails in posts.</p>
          </div>
          <div className="flex items-center gap-2">
            {fetchedAt && <span className="text-[11px] text-slate-500">{items.length} videos · fetched {timeAgo(fetchedAt)}</span>}
            <button onClick={() => refresh(true)} disabled={fetching} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
              <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin' : ''}`} /> {fetching ? 'Pulling…' : 'Pull fresh'}
            </button>
          </div>
        </div>

        {error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{error}</div>}

        {creators.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {creators.map((c) => (
              <span key={c} className="inline-flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-full px-2.5 py-0.5 text-[11px] text-slate-300">
                <MonitorPlay className="w-3 h-3 text-red-500" /> {c}
              </span>
            ))}
          </div>
        )}

        {/* Angle picker */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-500 uppercase tracking-wider">Repost angle</span>
          {['share', 'reaction', 'news', 'warning', 'insight', 'roundup'].map((a) => (
            <button key={a} onClick={() => setAngle(a)} className={`text-[11px] px-2.5 py-1 rounded-full border transition-colors capitalize ${angle === a ? 'border-[var(--pctg-primary)] bg-[var(--pctg-primary)]/10 text-[var(--pctg-primary)]' : 'border-slate-700 text-slate-400 hover:border-slate-500'}`}>{a}</button>
          ))}
        </div>
      </div>

      {/* Items grid */}
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Latest from creators</PanelLabel>
        {items.length === 0 && !fetching && (
          <p className="text-[11px] text-slate-500">No videos yet — press &quot;Pull fresh&quot; to fetch the latest uploads.</p>
        )}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((it) => (
            <div key={it.link} className="border border-slate-800 bg-slate-950 rounded-xl overflow-hidden flex flex-col hover:border-slate-600 transition-colors">
              {it.image && (
                <a href={it.link} target="_blank" rel="noreferrer" className="block aspect-video relative overflow-hidden bg-slate-900">
                  <img src={it.image} alt={it.title} className="w-full h-full object-cover" loading="lazy" />
                  <span className="absolute bottom-1.5 right-1.5 bg-black/80 text-white text-[10px] px-1.5 py-0.5 rounded font-medium">{it.creatorName}</span>
                </a>
              )}
              {!it.image && (
                <div className="aspect-video bg-slate-900 flex items-center justify-center">
                  <MonitorPlay className="w-8 h-8 text-slate-500" />
                </div>
              )}
              <div className="p-3 space-y-2 flex-1 flex flex-col">
                <a href={it.link} target="_blank" rel="noreferrer" className="text-sm text-slate-200 hover:text-[#e0313f] line-clamp-2 font-medium leading-tight">{it.title}</a>
                <div className="flex items-center gap-2 text-[10px] text-slate-500">
                  <span>{it.creatorHandle}</span>
                  {it.pubDate && <span>{timeAgo(it.pubDate)}</span>}
                  {it.views && <span>{it.views >= 1000000 ? `${(it.views / 1000000).toFixed(1)}M` : it.views >= 1000 ? `${Math.round(it.views / 1000)}K` : it.views} views</span>}
                </div>
                {it.snippet && <p className="text-[11px] text-slate-500 line-clamp-2 flex-1">{it.snippet}</p>}
                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    onClick={() => openDraft(it)}
                    disabled={generating === it.link}
                    className="flex-1 text-[11px] px-2.5 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md text-white font-medium flex items-center justify-center gap-1.5 disabled:opacity-50">
                    {generating === it.link ? <Loader2 className="w-3 h-3 animate-spin" /> : <Share2 className="w-3 h-3" />} Repost with credit
                  </button>
                  <a href={it.link} target="_blank" rel="noreferrer" className="p-1.5 bg-slate-800 hover:bg-slate-700 rounded-md text-slate-400" title="Open video">
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Draft editor */}
      {draftItem && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <PanelLabel>Repost draft</PanelLabel>
              <p className="text-[11px] text-slate-500 mt-1">Curated commentary with full credit to {draftItem.creatorHandle}. Edit if you want, then send to Social to post now or schedule.</p>
            </div>
            <button onClick={() => { setDraftItem(null); setDraftText(''); }} className="text-xs text-slate-500 hover:text-slate-300">Dismiss</button>
          </div>
          <a href={draftItem.link} target="_blank" rel="noreferrer" className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] break-all">{draftItem.title} — {draftItem.link}</a>
          {genError && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{genError}</div>}
          <textarea
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            rows={12}
            className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-sm text-slate-200 leading-relaxed focus:outline-none focus:border-[var(--pctg-primary)] resize-y"
          />
          <div className="flex items-center gap-2">
            <button onClick={sendToSocial} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-xs font-medium flex items-center gap-1.5">
              <Share2 className="w-3.5 h-3.5" /> Send to Social
            </button>
            <button onClick={() => copyText('creator-draft', draftText)} className="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs flex items-center gap-1.5">
              {copiedId === 'creator-draft' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copy draft
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
