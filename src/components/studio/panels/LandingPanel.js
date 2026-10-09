'use client';

import { useState } from 'react';
import { Loader2, Sparkles, ExternalLink, Download, Check, Copy } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

export default function LandingPanel() {
  const { copiedId, copyText } = useStudio();
  const [brief, setBrief] = useState('');
  const [res, setRes] = useState({ status: 'idle', data: null, error: '' });

  const run = async (e) => {
    e.preventDefault();
    setRes({ status: 'running', data: null, error: '' });
    try {
      const d = await (await fetch('/api/generate-landing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: brief }) })).json();
      if (d.error) setRes({ status: 'error', data: null, error: d.error });
      else setRes({ status: 'done', data: d, error: '' });
    } catch (err) { setRes({ status: 'error', data: null, error: String(err?.message || err) }); }
  };

  const d = res.data;
  const copyBtn = (id, text, label = 'Copy') => (
    <button onClick={() => copyText(id, text)} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5">
      {copiedId === id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {copiedId === id ? 'Copied' : label}
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Campaign landing page</PanelLabel>
        <p className="text-[11px] text-slate-500">Describe the campaign or build — get a headline, offer, bullets, CTAs, trust lines, FAQ, SEO meta and ready-to-paste HTML. Edit the JSON in <span className="font-mono">public/landing-pages.json</span> afterwards.</p>
        <form onSubmit={run} className="space-y-3">
          <textarea value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="e.g. Budget 1440p gaming build at £1099 for the Christmas rush — target first-time buyers who don't want a console, RTX 50-series GPU, free delivery + 2-year warranty." className="w-full h-28 bg-slate-950 border border-slate-800 rounded-lg p-3 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] resize-none" />
          <button type="submit" disabled={res.status === 'running' || !brief.trim()} className="px-5 py-2.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg font-medium text-sm flex items-center gap-2 disabled:opacity-50">
            {res.status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {res.status === 'running' ? 'Writing…' : 'Generate landing page'}
          </button>
        </form>
        {res.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{res.error}</div>}
      </div>

      {d && (
        <div className="space-y-6">
          <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400 uppercase tracking-wider">Copy</span>
              <div className="flex gap-2">
                {copyBtn('landing-json', JSON.stringify(d, null, 2), 'Copy JSON')}
                {copyBtn('landing-html', d.html, 'Copy HTML')}
              </div>
            </div>
            <div>
              <div className="text-lg font-semibold text-slate-100">{d.headline}</div>
              <div className="text-sm text-slate-400 mt-1">{d.subheadline}</div>
              <div className="text-sm font-medium text-emerald-300 mt-2">{d.offer}</div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider">Benefits</span>
                <ul className="text-xs text-slate-300 space-y-1 list-disc list-inside">{d.bullets?.map((b) => <li key={b}>{b}</li>)}</ul>
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider">Trust</span>
                <ul className="text-xs text-emerald-300/90 space-y-1">{d.trust?.map((t) => <li key={t}>✓ {t}</li>)}</ul>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">{d.ctas?.map((c) => <a key={c.label} href={c.url} target="_blank" rel="noreferrer" className="text-xs px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg font-medium inline-flex items-center gap-1.5">{c.label} <ExternalLink className="w-3 h-3" /></a>)}</div>
            <div className="text-[11px] text-slate-500"><span className="font-medium">SEO:</span> {d.metaTitle} · {d.metaDescription}</div>
          </div>
          <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6">
            <span className="text-xs text-slate-400 uppercase tracking-wider">FAQ</span>
            <div className="mt-3 space-y-2">
              {d.faq?.map((f) => (
                <div key={f.q} className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                  <div className="text-xs font-medium text-slate-200">{f.q}</div>
                  <div className="text-xs text-slate-400 mt-1">{f.a}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-slate-400 uppercase tracking-wider">HTML preview</span>
              <a href={`data:text/html;charset=utf-8,${encodeURIComponent(d.html)}`} download="landing.html" className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5"><Download className="w-3.5 h-3.5" /> Save .html</a>
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-lg p-4 max-h-96 overflow-auto" dangerouslySetInnerHTML={{ __html: d.html }} />
          </div>
        </div>
      )}
    </div>
  );
}
