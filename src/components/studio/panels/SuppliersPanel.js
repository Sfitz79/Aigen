'use client';

import { useState, useEffect } from 'react';
import { RefreshCw, Trash2, ExternalLink } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';

export default function SuppliersPanel() {
  const { copiedId, copyText } = useStudio();
  const [suppliers, setSuppliers] = useState([]);
  const [form, setForm] = useState({ name: '', type: 'supplier', url: '', feedUrl: '', feedType: 'rss', notes: '' });
  const [msg, setMsg] = useState({ status: 'idle', text: '' });
  const [products, setProducts] = useState([]);
  const [refreshState, setRefreshState] = useState({ status: 'idle', text: '' });
  const [comparison, setComparison] = useState([]);

  useEffect(() => {
    fetch('/api/suppliers').then((r) => r.json()).then((d) => setSuppliers(d.suppliers || [])).catch(() => {});
    try {
      const cached = localStorage.getItem('aigen-supplier-products');
      if (cached) { const p = JSON.parse(cached); setProducts(p); setComparison(compareLocal(p)); }
    } catch {}
  }, []);

  const compareLocal = (prods) => {
    const norm = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    const groups = new Map();
    for (const p of prods) {
      if (!p.price) continue;
      const key = norm(p.name).slice(0, 28);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    return [...groups.entries()].filter(([, arr]) => arr.length > 1).map(([, arr]) => {
      const sorted = arr.sort((a, b) => a.price - b.price);
      return { product: sorted[0].name, options: sorted, cheapest: sorted[0], saving: sorted[1] ? sorted[1].price - sorted[0].price : 0 };
    }).sort((a, b) => b.saving - a.saving).slice(0, 30);
  };

  const addSupplier = async () => {
    if (!form.name.trim()) return;
    const d = await (await fetch('/api/suppliers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })).json();
    if (d.error) setMsg({ status: 'error', text: d.error });
    else { setSuppliers(d.suppliers || []); setMsg({ status: 'done', text: 'Supplier added.' }); setForm({ name: '', type: 'supplier', url: '', feedUrl: '', feedType: 'rss', notes: '' }); }
  };

  const removeSupplier = async (id) => {
    const d = await (await fetch(`/api/suppliers?id=${encodeURIComponent(id)}`, { method: 'DELETE' })).json();
    setSuppliers(d.suppliers || []);
  };

  const refreshPrices = async () => {
    setRefreshState({ status: 'running', text: '' });
    try {
      const d = await (await fetch('/api/suppliers/refresh', { method: 'POST' })).json();
      if (d.error) setRefreshState({ status: 'error', text: d.error });
      else {
        setRefreshState({ status: 'done', text: `Fetched ${d.products} products from ${d.suppliers} suppliers${d.failed ? ` (${d.failed} failed)` : ''}.` });
        const p = await (await fetch('/api/suppliers')).json();
        // A failed fetch used to become `[]` and the panel then rendered "no
        // products" - indistinguishable from a genuinely empty catalogue. Say
        // which one it is, and honour the route's truncation flag so a partial
        // page is never presented as the whole price table.
        const prods = await fetch('/api/suppliers/products')
          .then((r) => r.json())
          .catch(() => ({ error: 'Could not reach /api/suppliers/products' }));
        if (prods.error) {
          setRefreshState({ status: 'error', text: prods.error });
        } else if (prods.products) {
          setProducts(prods.products);
          setComparison(compareLocal(prods.products));
          if (prods.truncated) {
            setRefreshState({
              status: 'done',
              text: `Fetched ${d.products} products from ${d.suppliers} suppliers${d.failed ? ` (${d.failed} failed)` : ''}. Showing ${prods.returned} of ${prods.total} - ${prods.note}`,
            });
          }
        }
      }
    } catch (err) { setRefreshState({ status: 'error', text: String(err?.message || err) }); }
  };

  const priceLabel = (p) => (p.price ? `£${Number(p.price).toLocaleString('en-GB')}` : '—');

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <PanelLabel>Suppliers &amp; distributors</PanelLabel>
          <button onClick={refreshPrices} disabled={refreshState.status === 'running'} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${refreshState.status === 'running' ? 'animate-spin' : ''}`} /> Refresh prices
          </button>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Name, e.g. Scan" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <select value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))} className="bg-slate-950 border border-slate-800 rounded-md px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
            <option value="supplier">Supplier</option>
            <option value="distributor">Distributor</option>
          </select>
          <input value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} placeholder="Website URL" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <input value={form.feedUrl} onChange={(e) => setForm((f) => ({ ...f, feedUrl: e.target.value }))} placeholder="Price feed URL (RSS / JSON / CSV)" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <select value={form.feedType} onChange={(e) => setForm((f) => ({ ...f, feedType: e.target.value }))} className="bg-slate-950 border border-slate-800 rounded-md px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
            <option value="rss">RSS feed</option>
            <option value="json">JSON feed</option>
            <option value="csv">CSV feed</option>
          </select>
          <button onClick={addSupplier} disabled={!form.name.trim()} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md text-xs font-medium disabled:opacity-50">Add supplier</button>
        </div>
        <input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Notes (terms, min order, discounts…)" className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
        {msg.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{msg.text}</div>}
        {refreshState.status === 'done' && <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-2">{refreshState.text}</div>}
        {refreshState.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{refreshState.text}</div>}
        {suppliers.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 text-left border-b border-slate-800">
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 pr-3 font-medium">Website</th>
                  <th className="py-2 pr-3 font-medium">Feed</th>
                  <th className="py-2 pr-3 font-medium">Notes</th>
                  <th className="py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {suppliers.map((s) => (
                  <tr key={s.id} className="border-b border-slate-800/50">
                    <td className="py-2 pr-3 text-slate-200 font-medium">{s.name}</td>
                    <td className="py-2 pr-3 text-slate-400 capitalize">{s.type}</td>
                    <td className="py-2 pr-3">{s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="text-[var(--pctg-primary)] hover:text-[#e0313f] break-all">{s.url}</a> : '—'}</td>
                    <td className="py-2 pr-3 text-slate-400 truncate max-w-[10rem]" title={s.feedUrl}>{s.feedUrl ? `${s.feedType}: ${s.feedUrl}` : '—'}</td>
                    <td className="py-2 pr-3 text-slate-500 truncate max-w-[10rem]" title={s.notes}>{s.notes || '—'}</td>
                    <td className="py-2"><button onClick={() => removeSupplier(s.id)} className="text-slate-500 hover:text-rose-400"><Trash2 className="w-4 h-4" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[11px] text-slate-500">Price feeds are pulled by RSS, JSON or CSV. Most UK suppliers (Scan, OCUK, Box) don't expose public price feeds — add them manually to <span className="font-mono">public/suppliers/prices.json</span> or use an RSS feed you control.</p>
      </div>

      {comparison.length > 0 && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-3">
          <PanelLabel>Price comparison — same product across suppliers</PanelLabel>
          <div className="space-y-3">
            {comparison.map((c, i) => (
              <div key={i} className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-sm text-slate-200 font-medium">{c.product}</span>
                  <span className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-full px-2 py-0.5">Cheapest {priceLabel(c.cheapest)} · save {priceLabel({ price: c.saving, currency: c.cheapest.currency })}</span>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-2">
                  {c.options.map((o, j) => (
                    <div key={j} className="flex items-center justify-between border border-slate-800 rounded-md px-3 py-1.5 text-xs">
                      <span className="text-slate-300">{o.supplier}</span>
                      <a href={o.url} target="_blank" rel="noreferrer" className="text-[var(--pctg-primary)] hover:text-[#e0313f] font-mono">{priceLabel(o)}</a>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {products.length > 0 && (
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-3">
          <PanelLabel>Fetched products ({products.length})</PanelLabel>
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 text-left border-b border-slate-800 sticky top-0 bg-slate-900">
                  <th className="py-2 pr-3 font-medium">Product</th>
                  <th className="py-2 pr-3 font-medium">Supplier</th>
                  <th className="py-2 pr-3 font-medium">Price</th>
                  <th className="py-2 font-medium">Link</th>
                </tr>
              </thead>
              <tbody>
                {products.slice(0, 100).map((p, i) => (
                  <tr key={i} className="border-b border-slate-800/50">
                    <td className="py-2 pr-3 text-slate-300">{p.name}</td>
                    <td className="py-2 pr-3 text-slate-400">{p.supplier}</td>
                    <td className="py-2 pr-3 text-slate-200 font-mono">{priceLabel(p)}</td>
                    <td className="py-2">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><ExternalLink className="w-3 h-3" /></a> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}