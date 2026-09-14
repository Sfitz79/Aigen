'use client';

import { useMemo, useState } from 'react';
import { ArrowRight, DollarSign, Loader2, ShieldCheck, Sparkles, TrendingUp } from 'lucide-react';

const EMPTY_FORM = {
  monthlyRevenue: 18000,
  operatingCosts: 7200,
  marketingBudget: 1800,
  desiredMargin: 28,
  growthRate: 18,
  requiredCapital: 12000,
};

export default function BusinessPanel() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const buildPlan = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/business/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Unable to build plan.');
      setPlan(data.plan);
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setLoading(false);
    }
  };

  const summaryCards = useMemo(() => {
    if (!plan) return [];
    return [
      { label: 'Monthly revenue', value: formatMoney(plan.summary.monthlyRevenue) },
      { label: 'Gross margin', value: `${plan.summary.margin.toFixed(1)}%` },
      { label: 'Cash reserve', value: formatMoney(plan.summary.requiredCapital) },
      { label: 'Growth outlook', value: `${plan.summary.growthRate}%` },
    ];
  }, [plan]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Finance & growth</p>
            <h3 className="mt-2 text-2xl font-semibold text-white">Business operating plan</h3>
          </div>
          <div className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] text-emerald-300">Local-first</div>
        </div>

        <div className="grid xl:grid-cols-[1.1fr_0.9fr] gap-4">
          <div className="space-y-3">
            <Field label="Monthly revenue">
              <input type="number" value={form.monthlyRevenue} onChange={(e) => setForm((p) => ({ ...p, monthlyRevenue: Number(e.target.value || 0) }))} className="field" />
            </Field>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Operating costs">
                <input type="number" value={form.operatingCosts} onChange={(e) => setForm((p) => ({ ...p, operatingCosts: Number(e.target.value || 0) }))} className="field" />
              </Field>
              <Field label="Marketing spend">
                <input type="number" value={form.marketingBudget} onChange={(e) => setForm((p) => ({ ...p, marketingBudget: Number(e.target.value || 0) }))} className="field" />
              </Field>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Target margin %">
                <input type="number" value={form.desiredMargin} onChange={(e) => setForm((p) => ({ ...p, desiredMargin: Number(e.target.value || 0) }))} className="field" />
              </Field>
              <Field label="Growth %">
                <input type="number" value={form.growthRate} onChange={(e) => setForm((p) => ({ ...p, growthRate: Number(e.target.value || 0) }))} className="field" />
              </Field>
              <Field label="Required capital">
                <input type="number" value={form.requiredCapital} onChange={(e) => setForm((p) => ({ ...p, requiredCapital: Number(e.target.value || 0) }))} className="field" />
              </Field>
            </div>
            <button onClick={buildPlan} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pctg-primary)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#e0313f] disabled:opacity-60">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Generate strategy
            </button>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-300"><ShieldCheck className="w-4 h-4 text-emerald-400" /> Business snapshot</div>
            {!plan ? (
              <div className="mt-4 text-sm text-slate-400">Fill in your numbers and generate a forecast, funding mix, and critical actions.</div>
            ) : (
              <div className="mt-4 space-y-3">
                {summaryCards.map((card) => (
                  <div key={card.label} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
                    <span className="text-xs uppercase tracking-wider text-slate-500">{card.label}</span>
                    <strong className="text-base text-white">{card.value}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>}

      {plan && (
        <div className="grid xl:grid-cols-[1.1fr_0.9fr] gap-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-300"><TrendingUp className="w-4 h-4 text-sky-400" /> 6-month forecast</div>
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-800">
              <table className="min-w-full divide-y divide-slate-800 text-left text-sm">
                <thead className="bg-slate-950/80 text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Month</th>
                    <th className="px-3 py-2">Revenue</th>
                    <th className="px-3 py-2">Costs</th>
                    <th className="px-3 py-2">Gross</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {plan.forecast.map((row) => (
                    <tr key={row.month} className="bg-slate-950/30 text-slate-200">
                      <td className="px-3 py-2 font-medium">{row.month}</td>
                      <td className="px-3 py-2">{formatMoney(row.revenue)}</td>
                      <td className="px-3 py-2">{formatMoney(row.costs + row.marketing)}</td>
                      <td className="px-3 py-2 text-emerald-300">{formatMoney(row.gross)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-300"><DollarSign className="w-4 h-4 text-amber-400" /> Funding options</div>
              <div className="mt-4 space-y-3">
                {plan.fundingOptions.map((option) => (
                  <div key={option.type} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-slate-100">{option.type}</span>
                      <span className="text-xs text-amber-300">{formatMoney(option.amount)}</span>
                    </div>
                    <div className="mt-2 text-[11px] uppercase tracking-wider text-slate-500">{option.rate}</div>
                    <div className="mt-1 text-xs text-slate-300">{option.bestFor}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-300"><ArrowRight className="w-4 h-4 text-violet-400" /> Key actions</div>
              <ul className="mt-4 space-y-3">
                {plan.priorities.map((item) => (
                  <li key={item.title} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    <div className="text-sm font-medium text-slate-100">{item.title}</div>
                    <div className="mt-1 text-xs text-slate-300">{item.detail}</div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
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

function formatMoney(value) {
  return `£${Number(value || 0).toLocaleString()}`;
}
