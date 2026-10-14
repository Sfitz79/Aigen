'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, ShoppingBag } from 'lucide-react';
import { useStudio } from '../StudioContext.js';
import { PanelLabel } from '../StudioUi.js';

const FIELD_CLASS = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-[var(--pctg-primary)] focus:outline-none';

export default function ShopifyPanel() {
  const { builds, activeBuild, buildPartsText } = useStudio();
  const [selectedBuildId, setSelectedBuildId] = useState(activeBuild?.id || '');
  const selectedBuild = useMemo(
    () => builds.find((build) => String(build.id) === String(selectedBuildId)) || activeBuild || null,
    [activeBuild, builds, selectedBuildId],
  );
  const [form, setForm] = useState({ title: '', description: '', sku: '', price: '' });
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/shopify', { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || `Shopify request failed (HTTP ${response.status}).`);
      setOverview(data);
    } catch (loadError) {
      setError(String(loadError?.message || loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadOverview(); }, [loadOverview]);

  const importSelectedBuild = () => {
    if (!selectedBuild) return;
    const exactParts = buildPartsText(selectedBuild);
    setForm({
      title: selectedBuild.productName || selectedBuild.name || '',
      description: [selectedBuild.description, exactParts].filter(Boolean).join('\n\n'),
      sku: selectedBuild.sku || '',
      price: '',
    });
    setNotice('Build details imported. Confirm the description and enter the approved selling price; component cost is not used as a selling price.');
  };

  const submitDraft = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/shopify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || `Shopify request failed (HTTP ${response.status}).`);
      setNotice(`Created "${data.product.title}" as an unpublished Shopify draft.`);
      setForm({ title: '', description: '', sku: '', price: '' });
      await loadOverview();
    } catch (submitError) {
      setError(String(submitError?.message || submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <PanelLabel>Shopify catalogue</PanelLabel>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Create reviewed product drafts in the PCTechGuyOnline store. This integration never publishes a product live.
          </p>
        </div>
        <button type="button" onClick={loadOverview} disabled={loading} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
        </button>
      </div>

      {loading && !overview && <p className="text-sm text-slate-400">Checking Shopify connection…</p>}
      {overview && !overview.configured && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
          <p className="font-semibold">Shopify is not configured on this server.</p>
          <p className="mt-1 text-amber-100/80">Set SHOPIFY_STORE_DOMAIN and SHOPIFY_ADMIN_ACCESS_TOKEN as server environment variables, then restart or redeploy. Grant the app the write_products scope. Never enter an access token into this form.</p>
          {overview.missing?.length > 0 && <p className="mt-2 font-mono text-xs">Missing: {overview.missing.join(', ')}</p>}
        </div>
      )}

      {overview?.configured && overview.shop && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <div>
            <p className="font-semibold text-emerald-100">{overview.shop.name}</p>
            <p className="mt-1 text-xs text-emerald-100/70">{overview.shop.myshopifyDomain} · {overview.shop.currencyCode}</p>
          </div>
          <a href={`https://${overview.shop.myshopifyDomain}/admin/products`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs text-emerald-200 hover:text-white">
            Open Shopify products <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {overview?.configured && overview.shop && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
          <form onSubmit={submitDraft} className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <h2 className="text-sm font-semibold text-slate-100">Create an unpublished product draft</h2>
            {builds.length > 0 && (
              <div className="flex gap-2">
                <select value={selectedBuildId} onChange={(event) => setSelectedBuildId(event.target.value)} className={FIELD_CLASS}>
                  <option value="">Select a saved PC build (optional)</option>
                  {builds.map((build) => <option key={build.id} value={build.id}>{build.name}</option>)}
                </select>
                <button type="button" onClick={importSelectedBuild} disabled={!selectedBuild} className="shrink-0 rounded-lg bg-slate-800 px-3 text-xs text-slate-200 disabled:opacity-50">Import build</button>
              </div>
            )}
            <input required maxLength={255} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Product title" className={FIELD_CLASS} />
            <textarea required maxLength={10000} rows={7} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Accurate product description and confirmed specifications" className={FIELD_CLASS} />
            <div className="grid gap-3 sm:grid-cols-2">
              <input required maxLength={100} value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} placeholder="SKU" className={FIELD_CLASS} />
              <label className="space-y-1 text-xs text-slate-400">
                <span>Approved selling price ({overview.shop.currencyCode})</span>
                <input required type="number" min="0.01" max="10000000" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} placeholder="Enter confirmed price" className={FIELD_CLASS} />
              </label>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">Creates a DRAFT with no image, inventory quantity, or sales-channel publication. Verify the listing, imagery, stock, shipping, and price in Shopify before publishing.</p>
            <button type="submit" disabled={submitting || !overview.configured} className="inline-flex items-center gap-2 rounded-lg bg-[var(--pctg-primary)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingBag className="h-4 w-4" />} {submitting ? 'Creating draft…' : 'Create Shopify draft'}
            </button>
          </form>

          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <h2 className="text-sm font-semibold text-slate-100">Recently updated products</h2>
            {overview.products?.length ? (
              <div className="mt-3 divide-y divide-slate-800">
                {overview.products.map((product) => (
                  <div key={product.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-slate-200">{product.title}</p>
                      <p className="mt-1 truncate text-xs text-slate-500">{product.handle}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${product.status === 'ACTIVE' ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-700 text-slate-300'}`}>{product.status}</span>
                  </div>
                ))}
              </div>
            ) : <p className="mt-3 text-sm text-slate-500">No products were returned.</p>}
          </div>
        </div>
      )}

      {notice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{notice}</p>}
      {error && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
    </div>
  );
}
