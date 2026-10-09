'use client';

import { useState } from 'react';
import { Loader2, Star, Check, Copy } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

export default function ReviewsPanel() {
  const { copiedId, copyText } = useStudio();
  const [form, setForm] = useState({ buildName: '', customerName: '' });
  const [res, setRes] = useState({ status: 'idle', data: null, error: '' });

  const run = async (e) => {
    e.preventDefault();
    setRes({ status: 'running', data: null, error: '' });
    try {
      const d = await (await fetch('/api/reviews/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })).json();
      if (d.error) setRes({ status: 'error', data: null, error: d.error });
      else setRes({ status: 'done', data: d, error: '' });
    } catch (err) { setRes({ status: 'error', data: null, error: String(err?.message || err) }); }
  };

  const d = res.data;
  const blocks = d ? [
    { id: 'rev-request', title: 'Review request', text: d.reviewRequest },
    { id: 'rev-photo', title: 'Photo ask', text: d.photoAsk },
    { id: 'rev-check', title: 'Check-in', text: d.checkIn },
  ] : [];

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Post-delivery follow-ups</PanelLabel>
        <p className="text-[11px] text-slate-500">Get more 5-star Trustpilot / Google reviews and UGC photos without sounding pushy. Generate all three messages, then send via email, WhatsApp or Messenger.</p>
        <form onSubmit={run} className="grid sm:grid-cols-2 gap-3">
          <input value={form.buildName} onChange={(e) => setForm((f) => ({ ...f, buildName: e.target.value }))} placeholder="Build, e.g. Valorant Beast RTX 5060 Ti" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <input value={form.customerName} onChange={(e) => setForm((f) => ({ ...f, customerName: e.target.value }))} placeholder="Customer name (optional)" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <button type="submit" disabled={res.status === 'running'} className="sm:col-span-2 px-5 py-2.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg font-medium text-sm flex items-center gap-2 justify-center disabled:opacity-50">
            {res.status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4" />} {res.status === 'running' ? 'Writing…' : 'Generate follow-up messages'}
          </button>
        </form>
        {res.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{res.error}</div>}
      </div>

      {d && (
        <div className="grid lg:grid-cols-3 gap-4">
          {blocks.map((b) => (
            <div key={b.id} className="border border-slate-800 bg-slate-900/50 rounded-xl p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400 uppercase tracking-wider">{b.title}</span>
                <button onClick={() => copyText(b.id, b.text)} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5">
                  {copiedId === b.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {copiedId === b.id ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed flex-1">{b.text}</p>
              <button onClick={() => copyText(`mailto-${b.id}`, `mailto:?subject=${encodeURIComponent('Your ' + (form.buildName || 'new PC'))}&body=${encodeURIComponent(b.text)}`)} className="text-[11px] text-[var(--pctg-primary)] hover:text-[#e0313f] self-start">Use as email →</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
