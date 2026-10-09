'use client';

import { useState, useEffect } from 'react';
import { Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { PanelLabel, CopyBtn } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

function localShort(v) {
  if (v == null) return '';
  const s = String(v);
  if (/^\+?\d+\s?%$/.test(s) || /breakout/i.test(s) || /top/i.test(s)) return s;
  const n = Number(v);
  if (!isFinite(n) || n < 0) return s;
  const p = String(n);
  if (p.length > 3) return `${(n / 1000).toFixed(1)}K`;
  return p;
}

function BriefBlock({ title, items, color }) {
  return (
    <div className="bg-slate-950 rounded-lg p-4">
      <span className="text-[10px] text-slate-500 uppercase tracking-wider">{title}</span>
      <ul className={`text-xs list-disc ml-4 mt-2 space-y-1 ${color}`}>
        {(items || []).map((it, i) => {
          let text = it;
          if (it && typeof it === 'object') {
            text = [it.product, it.reason, it.name, it.tone, it.pillar, it.format, it.demand, it.title, it.query, it.stockNote].filter((v) => v).join(' — ') || JSON.stringify(it);
          }
          return <li key={i}>{text}</li>;
        })}
      </ul>
    </div>
  );
}

export default function MarketPanel() {
  const { copiedId, copyText } = useStudio();
  const [status, setStatus] = useState({ status: 'idle', data: null, error: '' });
  const [items, setItems] = useState([]);
  const [pulling, setPulling] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [brief, setBrief] = useState(null);
  const [msg, setMsg] = useState('');
  const [trends, setTrends] = useState({ keywords: [], error: '', degraded: false, loading: false });

  const loadTrends = async (live = false) => {
    setTrends((p) => ({ ...p, loading: live }));
    try {
      const res = await fetch(`/api/trends?cache=${live ? 0 : 1}`);
      const d = await res.json();
      const errors = d.errors;
      const errorMsg = errors ? Object.entries(errors).map(([k, v]) => `${k}: ${v}`).join('; ') : '';
      setTrends({ keywords: d.keywords || [], error: errorMsg, degraded: d.degraded || false, loading: false });
    } catch (err) {
      setTrends((p) => ({ ...p, loading: false, error: String(err?.message || err) }));
    }
  };
  useEffect(() => { loadTrends(); }, []);

  const load = async () => {
    try {
      const d = await (await fetch('/api/market/status')).json();
      setStatus({ status: 'done', data: d, error: '' });
      setBrief(d.brief);
      const itemsRes = await (await fetch('/api/market/fetch?cache=1')).json();
      setItems(itemsRes.items || []);
    } catch (err) { setStatus({ status: 'error', data: null, error: String(err?.message || err) }); }
  };
  useEffect(() => { load(); }, []);

  const pull = async () => {
    setPulling(true);
    setMsg('');
    try {
      const d = await (await fetch('/api/market/fetch')).json();
      setItems(d.items || []);
      setMsg(`Pulled ${d.total} signals.`);
    } catch (err) { setMsg(String(err?.message || err)); }
    setPulling(false);
  };

  const analyze = async () => {
    setAnalyzing(true);
    setMsg('');
    try {
      const d = await (await fetch('/api/market/analyze', { method: 'POST' })).json();
      if (d.error) setMsg(d.error);
      else setBrief(d.brief);
    } catch (err) { setMsg(String(err?.message || err)); }
    setAnalyzing(false);
  };

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <PanelLabel>Market pulse — what&apos;s hot right now</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">Pulled from HotUKDeals, r/buildapcsalesuk and r/buildapc. Filtered to PC hardware, tagged with prices and stock notes.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={pull} disabled={pulling} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
              {pulling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} {pulling ? 'Pulling…' : 'Pull signals'}
            </button>
            <button onClick={analyze} disabled={analyzing || items.length === 0} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50">
              {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} {analyzing ? 'Analysing…' : 'Generate weekly brief'}
            </button>
          </div>
        </div>
        {status.data && <div className="text-[11px] text-slate-500">Sources: 3 · items stored: {status.data.items} · last pull: {status.data.pulledAt ? new Date(status.data.pulledAt).toLocaleString() : 'never'}</div>}
        {status.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{status.error}</div>}
        {msg && <div className={`text-xs rounded-lg p-2 border ${msg.startsWith('Pulled') || msg === 'done' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>{msg}</div>}
      </div>

      {brief && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <PanelLabel>Weekly market brief</PanelLabel>
            <CopyBtn id="market-brief" text={JSON.stringify(brief, null, 2)} copiedId={copiedId} onCopy={copyText} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <BriefBlock title="Trending / top sellers" items={brief.topSellers} color="text-emerald-300" />
            <BriefBlock title="Demand signals" items={brief.demand} color="text-sky-300" />
            <BriefBlock title="Stock / availability" items={brief.stockNotes} color="text-amber-300" />
            <BriefBlock title="Trends to reference" items={brief.trends} color="text-[#8ecbff]" />
          </div>
          <div className="bg-slate-950 rounded-lg p-4">
            <span className="text-[10px] text-slate-500 uppercase tracking-wider">In one paragraph</span>
            <p className="text-sm text-slate-300 mt-1">{brief.brief}</p>
          </div>
        </div>
      )}

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-3">
        <PanelLabel>Raw signals ({items.length})</PanelLabel>
        {items.length === 0 && <p className="text-[11px] text-slate-500">Nothing pulled yet — press &quot;Pull signals&quot;.</p>}
        <div className="space-y-1.5">
          {items.slice(0, 30).map((i) => (
            <div key={i.link} className="flex items-center gap-2 text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
              <a href={i.link} target="_blank" rel="noreferrer" className="text-slate-300 hover:text-[#e0313f] truncate flex-1">{i.title}</a>
              {i.price && <span className="text-emerald-300 font-mono">£{i.price}</span>}
              {i.stockNote && <span className="text-amber-300 text-[10px]">{i.stockNote}</span>}
              <span className="text-slate-500 w-28 truncate text-right">{i.source}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <PanelLabel>Google Trends — search interest (free)</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">Relative 0–100 interest over time + rising related queries for your PC keywords. Great for spotting demand before it peaks.</p>
          </div>
          <button onClick={() => loadTrends(true)} disabled={trends.loading} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
            {trends.loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} {trends.loading ? 'Fetching…' : 'Refresh trends'}
          </button>
        </div>

        {trends.degraded && trends.keywords.length > 0 && !trends.error && (
          <div className="text-xs text-sky-300 bg-sky-500/10 border border-sky-500/30 rounded-lg p-3">
            <span className="font-medium">Live charts are being rate-limited on this network</span>
            <p className="text-[11px] text-sky-200/80 mt-1">Showing Google&apos;s live related UK searches instead — still great buyer-intent data. Live charts come back automatically when Google stops throttling this IP.</p>
          </div>
        )}

        {trends.error && (
          <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
            <span className="font-medium">Couldn&apos;t pull live Google Trends data</span>
            <p className="text-[11px] text-amber-200/80 mt-1">{trends.error}</p>
            <p className="text-[11px] text-amber-200/60 mt-1">Google rate-limits unofficial access from this network. Any previously cached data still shows below; try again later, a different network, or add the free trendsmcp.ai key in Settings for reliable live charts.</p>
          </div>
        )}

        {trends.keywords.length === 0 && !trends.error && (
          <p className="text-[11px] text-slate-500">No trend data yet — press &quot;Refresh trends&quot;. Live data is cached so it shows here even if Google later rate-limits you.</p>
        )}

        {trends.keywords.map((k) => (
          <div key={k.keyword} className="border border-slate-800 bg-slate-950 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-200 font-medium">{k.keyword} <span className="text-slate-500 font-normal">· {k.geo}</span></span>
            </div>
            {k.points && k.points.length > 0 && (
              <div className="h-40">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={k.points} margin={{ top: 5, right: 5, bottom: 0, left: -20 }}>
                    <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(d) => d.slice(2)} minTickGap={24} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#64748b' }} />
                    <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#e2e8f0' }} />
                    <Line type="monotone" dataKey="value" stroke="#34d399" strokeWidth={2} dot={false} name="Interest" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
            {k.related && k.related.length > 0 && (
              <div className="space-y-1.5">
                {k.source === 'autocomplete' && (
                  <p className="text-[10px] text-slate-500">Live chart blocked on this network — showing Google&apos;s related UK searches instead (buyer-intent + AEO gold).</p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {k.related.map((r, i) => (
                    <span key={r.query + i} className="text-[11px] bg-slate-800 border border-slate-700 rounded-full px-2.5 py-0.5 text-slate-300">
                      {r.query} {r.value != null && <span className="text-emerald-400">{localShort(r.value)}</span>}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
