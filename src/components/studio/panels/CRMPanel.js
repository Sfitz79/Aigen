'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, Mail, MessageCircle, Plus, Trash2, TrendingUp, Users } from 'lucide-react';
import { handoffOptions } from '../../../lib/leadHandoff';

const STATUS_OPTIONS = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
];

const STATUS_BADGE = {
  new: 'bg-sky-500/15 text-sky-200 border border-sky-500/30',
  contacted: 'bg-amber-500/15 text-amber-200 border border-amber-500/30',
  quoted: 'bg-purple-500/15 text-purple-200 border border-purple-500/30',
  follow_up: 'bg-indigo-500/15 text-indigo-200 border border-indigo-500/30',
  won: 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/30',
  lost: 'bg-rose-500/15 text-rose-200 border border-rose-500/30',
};

export default function CRMPanel() {
  const [leads, setLeads] = useState([]);
  const [stats, setStats] = useState({ total: 0, hot: 0, won: 0, lost: 0, quoteValue: 0, byStatus: {} });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', phone: '', source: 'website', budget: '', status: 'new', notes: '' });
  const [insight, setInsight] = useState(null);
  const [insightLoading, setInsightLoading] = useState(false);

  const fetchInsight = async () => {
    try {
      setInsightLoading(true);
      const res = await fetch('/api/leads/insights', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      const data = await res.json();
      if (res.ok && data.ok) setInsight(data.insight);
    } catch (err) {
      // non-fatal: insight is a convenience surface
    } finally {
      setInsightLoading(false);
    }
  };

  useEffect(() => { fetchInsight(); }, []);

  const fetchLeads = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/crm');
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to load leads.');
      setLeads(data.leads || []);
      setStats(data.stats || { total: 0, hot: 0, won: 0, lost: 0, quoteValue: 0, byStatus: {} });
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchLeads(); }, []);

  const sorted = useMemo(() => [...leads].sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)), [leads]);

  const addLead = async () => {
    if (!form.name.trim()) {
      setError('Lead name is required.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        source: form.source,
        budget: Number(form.budget || 0),
        status: form.status,
        notes: form.notes.trim(),
      };

      const res = await fetch('/api/crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Add lead failed.');
      setForm({ name: '', email: '', phone: '', source: 'website', budget: '', status: 'new', notes: '' });
      await fetchLeads();
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (id, status) => {
    try {
      setSaving(true);
      const res = await fetch(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Status update failed.');
      await fetchLeads();
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const deleteLead = async (id) => {
    try {
      setSaving(true);
      const res = await fetch(`/api/crm/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Delete failed.');
      await fetchLeads();
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const statusCounts = STATUS_OPTIONS.map((option) => ({ ...option, count: stats.byStatus?.[option.value] || 0 }));

  return (
    <div className="space-y-6">
      <div className="grid md:grid-cols-4 gap-3">
        <Metric label="Total leads" value={stats.total} icon={<Users className="w-4 h-4" />} />
        <Metric label="Hot pipeline" value={stats.hot} icon={<TrendingUp className="w-4 h-4" />} />
        <Metric label="Won" value={stats.won} icon={<CheckCircle2 className="w-4 h-4" />} />
        <Metric label="Quote value" value={`£${Number(stats.quoteValue || 0).toLocaleString()}`} icon={<ArrowRight className="w-4 h-4" />} />
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4">
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Lead insight (conversion drivers)</h3>
          <button onClick={fetchInsight} disabled={insightLoading} className="text-[11px] text-slate-400 hover:text-slate-200 disabled:opacity-60">
            {insightLoading ? 'Analysing…' : 'Refresh'}
          </button>
        </div>
        <div className="text-sm text-slate-200">
          {insightLoading && !insight ? 'Analysing leads…' : (insight?.summary || 'No insight yet.')}
        </div>
        {insight?.leads != null && <div className="mt-2 text-[11px] text-slate-500">{insight.leads} leads analysed</div>}
      </div>

      <div className="grid xl:grid-cols-[360px_minmax(0,1fr)] gap-4">
        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-3">New lead</h3>
          <div className="space-y-3">
            <Field label="Name"><input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} className="field" placeholder="Alex Smith" /></Field>
            <Field label="Email"><input value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} className="field" placeholder="alex@email.com" /></Field>
            <Field label="Phone"><input value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} className="field" placeholder="07444 123456" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Source">
                <select value={form.source} onChange={(e) => setForm((p) => ({ ...p, source: e.target.value }))} className="field">
                  <option value="website">Website</option>
                  <option value="facebook">Facebook</option>
                  <option value="instagram">Instagram</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="referral">Referral</option>
                  <option value="other">Other</option>
                </select>
              </Field>
              <Field label="Budget">
                <input value={form.budget} onChange={(e) => setForm((p) => ({ ...p, budget: e.target.value }))} className="field" placeholder="1200" />
              </Field>
            </div>
            <Field label="Status">
              <select value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))} className="field">
                {STATUS_OPTIONS.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
              </select>
            </Field>
            <Field label="Notes"><textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} rows={4} className="field" placeholder="Needs 1440p gaming build, budget around £1,500." /></Field>
            <button onClick={addLead} disabled={saving} className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-white font-medium disabled:opacity-60">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Add lead
            </button>
          </div>
        </div>

        <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Pipeline</h3>
            <span className="text-[11px] text-slate-500">{sorted.length} total</span>
          </div>

          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2 mb-4">
            {statusCounts.map((status) => (
              <div key={status.value} className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">{status.label}</div>
                <div className="text-lg font-bold text-slate-100 mt-1">{status.count}</div>
              </div>
            ))}
          </div>

          {error && <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>}

          {loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="w-4 h-4 animate-spin" /> Loading leads…</div>
          ) : sorted.length === 0 ? (
            <div className="text-sm text-slate-500">No leads added yet. Add your first customer inquiry.</div>
          ) : (
            <div className="space-y-3">
              {sorted.map((lead) => (
                <div key={lead.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium text-slate-100">{lead.name}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {lead.email || 'No email'}{lead.email && lead.phone ? ' • ' : ''}{lead.phone || ''}
                      </div>
                    </div>
                    <span className={`rounded-full px-2 py-1 text-[10px] font-medium ${STATUS_BADGE[lead.status] || STATUS_BADGE.new}`}>{STATUS_OPTIONS.find((o) => o.value === lead.status)?.label || 'New'}</span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="rounded bg-slate-800 px-2 py-1">{lead.source}</span>
                    <span className="rounded bg-slate-800 px-2 py-1">Budget: £{Number(lead.budget || 0).toLocaleString()}</span>
                    <span className="rounded bg-slate-800 px-2 py-1">{new Date(lead.updatedAt || lead.createdAt).toLocaleDateString()}</span>
                  </div>

                  {lead.notes && <div className="mt-3 text-[11px] text-slate-300 whitespace-pre-line">{lead.notes}</div>}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <select value={lead.status} onChange={(e) => updateStatus(lead.id, e.target.value)} className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-[11px] text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
                      {STATUS_OPTIONS.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                    </select>
                    <LeadHandoff lead={lead} />
                    <button onClick={() => deleteLead(lead.id)} className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 text-[11px] text-rose-200 hover:bg-rose-500/15"><Trash2 className="w-3.5 h-3.5" /> Delete</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * One-click WhatsApp / email handoff (R&D finding 28f9a9a1cb).
 *
 * Deliberately does NOT touch the lead's status. Opening a chat is not proof a
 * message was sent, and marking a lead "contacted" on a click would write an
 * unverified claim into the pipeline. The owner marks that themselves.
 */
function LeadHandoff({ lead }) {
  const { options, missing } = handoffOptions(lead);
  if (!options.length) {
    return <span className="text-[11px] text-slate-500" title={missing.join('; ')}>No contact channel</span>;
  }
  return (
    <>
      {options.map((option) => (
        <a
          key={option.kind}
          href={option.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-200 hover:bg-emerald-500/15"
          title={`Open ${option.label} with a prefilled message`}
        >
          {option.kind === 'whatsapp' ? <MessageCircle className="w-3.5 h-3.5" /> : <Mail className="w-3.5 h-3.5" />} {option.label}
        </a>
      ))}
      {missing.length > 0 && <span className="text-[10px] text-slate-500">{missing.join(' · ')}</span>}
    </>
  );
}

function Metric({ label, value, icon }) {
  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4">
      <div className="flex items-center justify-between gap-2 text-slate-400 text-[11px] uppercase tracking-wider">
        <span>{label}</span>
        <span className="text-[var(--pctg-primary)]">{icon}</span>
      </div>
      <div className="mt-3 text-2xl font-bold text-slate-100">{value}</div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block text-[11px] uppercase tracking-wider text-slate-500">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}
