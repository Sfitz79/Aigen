'use client';

import { useState, useEffect } from 'react';
import { RefreshCw, Loader2, Sparkles, Trash2, Share2, Check, Copy } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

const CONTENT_PRESETS = [
  { name: 'TechRadar', url: 'https://www.techradar.com/rss' },
  { name: "Tom's Hardware", url: 'https://www.tomshardware.com/feeds/all' },
  { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
  { name: 'VideoCardz', url: 'https://videocardz.com/feed' },
  { name: 'KitGuru', url: 'https://www.kitguru.net/feed/' },
];

export default function ContentPanel() {
  const { jumpToSocial, copiedId, copyText } = useStudio();
  const [feeds, setFeeds] = useState([]);
  const [feedName, setFeedName] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [feedMsg, setFeedMsg] = useState({ status: 'idle', text: '' });
  const [items, setItems] = useState([]);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState([]);
  const [briefs, setBriefs] = useState([]);
  const [briefing, setBriefing] = useState(false);
  const [briefError, setBriefError] = useState('');

  useEffect(() => {
    fetch('/api/content/feeds').then((r) => r.json()).then((d) => setFeeds(d.feeds || [])).catch(() => {});
    refresh(false);
  }, []);

  const refresh = async (live) => {
    setFetching(true);
    setError('');
    try {
      const d = await (await fetch(`/api/content/fetch${live ? '' : '?cache=1'}`)).json();
      if (d.error) setError(d.error);
      else setItems(d.items || []);
    } catch (err) { setError(String(err?.message || err)); }
    setFetching(false);
  };

  const addFeed = async (name, url) => {
    setFeedMsg({ status: 'running', text: '' });
    try {
      const d = await (await fetch('/api/content/feeds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, url }) })).json();
      if (d.error) setFeedMsg({ status: 'error', text: d.error });
      else { setFeeds(d.feeds || []); setFeedMsg({ status: 'done', text: 'Feed added.' }); setFeedName(''); setFeedUrl(''); }
    } catch (err) { setFeedMsg({ status: 'error', text: String(err?.message || err) }); }
  };

  const removeFeed = async (url) => {
    try {
      const d = await (await fetch(`/api/content/feeds?url=${encodeURIComponent(url)}`, { method: 'DELETE' })).json();
      setFeeds(d.feeds || []);
    } catch {}
  };

  const toggleSelect = (link) => setSelected((prev) => (prev.includes(link) ? prev.filter((l) => l !== link) : [...prev, link]));

  const analyze = async () => {
    const chosen = items.filter((i) => selected.includes(i.link));
    if (chosen.length === 0) return;
    setBriefing(true);
    setBriefError('');
    setBriefs([]);
    try {
      const d = await (await fetch('/api/content/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: chosen }) })).json();
      if (d.error) setBriefError(d.error);
      else setBriefs(d.items || []);
    } catch (err) { setBriefError(String(err?.message || err)); }
    setBriefing(false);
  };

  const sendToSocial = (b) => {
    const text = `${b.headline}\n\n${b.summary} ${b.hook}\n${b.hashtags}`;
    jumpToSocial(text);
  };

  const [quickBriefing, setQuickBriefing] = useState(null);

  const quickBrief = async (it) => {
    setQuickBriefing(it.link);
    setBriefError('');
    try {
      const d = await (await fetch('/api/content/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [it] }) })).json();
      if (d.error) setBriefError(d.error);
      else setBriefs((prev) => [...(d.items || []), ...prev.filter((b) => b.link !== it.link)]);
    } catch (err) { setBriefError(String(err?.message || err)); }
    setQuickBriefing(null);
  };

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <PanelLabel>News feeds</PanelLabel>
          <button onClick={() => refresh(true)} disabled={fetching} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin' : ''}`} /> {fetching ? 'Fetching…' : 'Refresh all feeds'}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CONTENT_PRESETS.map((p) => (
            <button key={p.url} onClick={() => addFeed(p.name, p.url)} className="text-[11px] px-2.5 py-1 bg-slate-800 hover:bg-[var(--pctg-primary)]/40 rounded-full text-slate-300">+ {p.name}</button>
          ))}
        </div>
        <div className="grid sm:grid-cols-[1fr_2fr_auto] gap-2">
          <input value={feedName} onChange={(e) => setFeedName(e.target.value)} placeholder="Feed name" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <input value={feedUrl} onChange={(e) => setFeedUrl(e.target.value)} placeholder="RSS / Atom feed URL" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <button onClick={() => addFeed(feedName, feedUrl)} disabled={!feedUrl.trim()} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md text-xs font-medium disabled:opacity-50">Add feed</button>
        </div>
        {feedMsg.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{feedMsg.text}</div>}
        {feeds.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {feeds.map((f) => (
              <span key={f.url} className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-full pl-3 pr-1.5 py-1 text-xs text-slate-300">
                {f.name}
                <button onClick={() => removeFeed(f.url)} className="text-slate-500 hover:text-rose-400"><Trash2 className="w-3 h-3" /></button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <PanelLabel>Latest stories</PanelLabel>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500">{items.length} items · {selected.length} selected</span>
            <button onClick={analyze} disabled={briefing || selected.length === 0} className="px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md text-xs font-medium flex items-center gap-1.5 disabled:opacity-50">
              {briefing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Turn selection into posts
            </button>
          </div>
        </div>
        {error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{error}</div>}
        {items.length === 0 && !fetching && <p className="text-[11px] text-slate-500">No stories yet — press "Refresh all feeds" to pull the latest tech news.</p>}
        <div className="grid md:grid-cols-2 gap-2">
          {items.map((it) => (
            <label key={it.link} className={`flex items-start gap-3 border rounded-lg p-3 cursor-pointer transition-colors ${selected.includes(it.link) ? 'border-[var(--pctg-primary)] bg-[var(--pctg-primary)]/5' : 'border-slate-800 bg-slate-950 hover:border-slate-600'}`}>
              <input type="checkbox" checked={selected.includes(it.link)} onChange={() => toggleSelect(it.link)} className="mt-1 accent-[var(--pctg-primary)]" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[10px] text-slate-500">
                  <span className="text-[var(--pctg-primary)] uppercase tracking-wider">{it.source}</span>
                  <span>{it.pubDate ? new Date(it.pubDate).toLocaleDateString() : ''}</span>
                </div>
                <a href={it.link} target="_blank" rel="noreferrer" className="block text-sm text-slate-200 hover:text-[#e0313f] line-clamp-2 font-medium">{it.title}</a>
                {it.snippet && <p className="text-xs text-slate-500 line-clamp-2 mt-1">{it.snippet}</p>}
                <button
                  onClick={(e) => { e.preventDefault(); quickBrief(it); }}
                  disabled={quickBriefing === it.link}
                  className="mt-2 text-[11px] px-2.5 py-1 bg-slate-800 hover:bg-[var(--pctg-primary)]/40 rounded-md text-slate-300 flex items-center gap-1.5 disabled:opacity-50">
                  {quickBriefing === it.link ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />} Quick brief
                </button>
              </div>
            </label>
          ))}
        </div>
      </div>

      {briefError && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{briefError}</div>}
      {briefs.length > 0 && (
        <div className="space-y-4">
          <PanelLabel>AI briefs — edit, then send to Social to publish or schedule</PanelLabel>
          {briefs.map((b, i) => (
            <div key={i} className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 space-y-3">
              <a href={b.link} target="_blank" rel="noreferrer" className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] break-all">{b.link}</a>
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-400 uppercase tracking-wider">Headline</label>
                  <input value={b.headline} onChange={(e) => { const copy = [...briefs]; copy[i] = { ...copy[i], headline: e.target.value }; setBriefs(copy); }} className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 uppercase tracking-wider">Hashtags</label>
                  <input value={b.hashtags} onChange={(e) => { const copy = [...briefs]; copy[i] = { ...copy[i], hashtags: e.target.value }; setBriefs(copy); }} className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 uppercase tracking-wider">Summary</label>
                <textarea value={b.summary} onChange={(e) => { const copy = [...briefs]; copy[i] = { ...copy[i], summary: e.target.value }; setBriefs(copy); }} rows={2} className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] resize-none" />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 uppercase tracking-wider">Hook</label>
                <textarea value={b.hook} onChange={(e) => { const copy = [...briefs]; copy[i] = { ...copy[i], hook: e.target.value }; setBriefs(copy); }} rows={2} className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] resize-none" />
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => sendToSocial(b)} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-xs font-medium flex items-center gap-1.5"><Share2 className="w-3.5 h-3.5" /> Send to Social</button>
                <button onClick={() => copyText(b.link, `${b.headline}\n\n${b.summary} ${b.hook}\n${b.link}\n${b.hashtags}`)} className="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs flex items-center gap-1.5">
                  {copiedId === b.link ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copy draft
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}