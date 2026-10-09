'use client';

import { useState } from 'react';
import { PoundSterling, Plus, X, Loader2, Check, Copy } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

export default function MarginPanel() {
  const { copiedId, copyText } = useStudio();
  const [price, setPrice] = useState('');
  const [rows, setRows] = useState([{ name: '', qty: 1, cost: '' }]);
  const [res, setRes] = useState({ status: 'idle', data: null, error: '' });

  const setRow = (i, patch) => setRows((r) => r.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));

  const run = async (e) => {
    e.preventDefault();
    setRes({ status: 'running', data: null, error: '' });
    try {
      const d = await (await fetch('/api/margin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ price, components: rows }) })).json();
      if (d.error) setRes({ status: 'error', data: null, error: d.error });
      else setRes({ status: 'done', data: d, error: '' });
    } catch (err) { setRes({ status: 'error', data: null, error: String(err?.message || err) }); }
  };

  const d = res.data;
  const pctClass = d?.marginPct >= 45 ? 'text-rose-300' : d?.marginPct >= 15 ? 'text-emerald-300' : 'text-amber-300';

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Price a build &amp; generate a quote</PanelLabel>
        <p className="text-[11px] text-slate-500">Component costs are auto-matched against <span className="font-mono">public/suppliers/prices.json</span> (name matching). Enter a manual cost to override, or leave blank to auto-match.</p>
        <form onSubmit={run} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 uppercase tracking-wider">Selling price (£)</label>
              <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 1499" className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
            </div>
            <div className="flex items-end pb-1 text-[11px] text-slate-500">Includes build, testing &amp; warranty in your margin.</div>
          </div>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="flex gap-2 items-center">
                <input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="Component, e.g. RTX 5070 Ti" className="flex-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
                <input type="number" min="1" value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} className="w-16 bg-slate-950 border border-slate-800 rounded-md px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" title="Qty" />
                <input value={r.cost} onChange={(e) => setRow(i, { cost: e.target.value })} placeholder="cost £ (auto)" className="w-28 bg-slate-950 border border-slate-800 rounded-md px-2 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
                {rows.length > 1 && <button type="button" onClick={() => setRows((x) => x.filter((_, idx) => idx !== i))} className="text-slate-500 hover:text-rose-400"><X className="w-4 h-4" /></button>}
              </div>
            ))}
            <button type="button" onClick={() => setRows((r) => [...r, { name: '', qty: 1, cost: '' }])} className="flex items-center gap-1 text-xs text-[var(--pctg-primary)] hover:text-[#e0313f]"><Plus className="w-3.5 h-3.5" /> Add component</button>
          </div>
          <button type="submit" disabled={res.status === 'running'} className="px-5 py-2.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg font-medium text-sm flex items-center gap-2 disabled:opacity-50">
            {res.status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <PoundSterling className="w-4 h-4" />} {res.status === 'running' ? 'Working…' : 'Calculate & draft quote'}
          </button>
        </form>
        {res.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{res.error}</div>}
      </div>

      {d && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className="border border-slate-800 bg-slate-950 rounded-xl p-4">
              <div className="text-[10px] text-slate-500 uppercase tracking-wider">Component cost</div>
              <div className="text-2xl font-bold text-slate-200 mt-1">£{d.cost.toLocaleString()}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-xl p-4">
              <div className="text-[10px] text-slate-500 uppercase tracking-wider">Gross profit</div>
              <div className="text-2xl font-bold text-slate-200 mt-1">£{d.margin.toLocaleString()}</div>
            </div>
            <div className="border border-slate-800 bg-slate-950 rounded-xl p-4">
              <div className="text-[10px] text-slate-500 uppercase tracking-wider">Margin</div>
              <div className={`text-2xl font-bold mt-1 ${pctClass}`}>{d.marginPct}%</div>
            </div>
          </div>

          {d.flags?.length > 0 && (
            <div className="space-y-1.5">
              {d.flags.map((f, i) => (
                <div key={i} className={`text-xs rounded-lg p-2 border ${f.kind === 'low' ? 'bg-amber-500/10 border-amber-500/30 text-amber-300' : f.kind === 'high' ? 'bg-rose-500/10 border-rose-500/30 text-rose-300' : 'bg-sky-500/10 border-sky-500/30 text-sky-300'}`}>{f.text}</div>
              ))}
            </div>
          )}

          <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6">
            <div className="flex items-center justify-between mb-3">
              <PanelLabel>Quote to send</PanelLabel>
              <button onClick={() => copyText('margin-quote', d.quote)} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5">
                {copiedId === 'margin-quote' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {copiedId === 'margin-quote' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="text-xs whitespace-pre-wrap bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-300 font-sans">{d.quote}</pre>
            <div className="mt-3 space-y-1 text-[11px] text-slate-500">
              {d.lines.map((l, i) => <div key={i}>{l}</div>)}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
