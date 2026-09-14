'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, BrainCircuit, CalendarClock, CircleDollarSign, Megaphone, MessageSquareText, Search, ShieldCheck, Sparkles, TrendingUp } from 'lucide-react';
import { PanelLabel } from '../StudioUi';

export default function OpsPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/ops');
        const json = await res.json();
        if (!res.ok || !json?.ok) throw new Error(json?.error || 'Unable to load ops dashboard');
        if (active) setData(json);
      } catch (err) {
        if (active) setError(String(err?.message || err));
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, []);

  if (loading) {
    return <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 text-sm text-slate-300"><Sparkles className="w-4 h-4 animate-pulse text-[var(--pctg-primary)]" /> Loading Ops Center…</div>;
  }

  if (error) {
    return <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">{error}</div>;
  }

  const overview = data?.overview || {};

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] border border-violet-500/30 bg-gradient-to-br from-violet-600/90 via-indigo-500/90 to-cyan-500/90 p-[1px] shadow-[0_20px_50px_rgba(12,18,40,0.45)]">
        <div className="rounded-[27px] bg-slate-950/85 p-5 backdrop-blur-sm">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-300">Growth command centre</p>
              <h3 className="mt-2 text-2xl font-semibold text-white">Ops Center</h3>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] text-violet-200">
              <ShieldCheck className="w-3.5 h-3.5" /> Live overview
            </div>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {Object.entries(overview).map(([key, value], index) => (
              <div key={key} className={`rounded-2xl border border-white/10 bg-gradient-to-br ${index % 4 === 0 ? 'from-violet-500/15 to-indigo-500/10' : index % 4 === 1 ? 'from-cyan-500/15 to-sky-500/10' : index % 4 === 2 ? 'from-emerald-500/15 to-teal-500/10' : 'from-amber-500/15 to-orange-500/10'} p-3`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] uppercase tracking-[0.18em] text-slate-400">{labelFor(key)}</div>
                  <div className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.8)]" />
                </div>
                <div className="mt-3 text-2xl font-bold text-white">{value}</div>
                <div className="mt-3 flex items-end gap-1 h-8">
                  {[40, 56, 48, 72, 64, 88, 74].map((bar, i) => (
                    <div key={i} className="flex-1 rounded-t-md bg-gradient-to-t from-[var(--pctg-primary)]/30 to-[var(--pctg-primary)]" style={{ height: `${bar}%` }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-cyan-300" />
            <PanelLabel info="Campaigns are ranked by ROAS, channel, and next action so you can shift spend toward what is actually working.">Campaign ops</PanelLabel>
          </div>
          <div className="mt-4 space-y-3">
            {(data?.campaigns || []).map((campaign, ci) => (
              <div key={`${campaign.name}-${ci}`} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                  <div>
                    <div className="text-sm font-semibold text-white">{campaign.name}</div>
                    <div className="mt-1 text-[11px] uppercase tracking-[0.12em] text-slate-500">{campaign.channel}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] uppercase tracking-wider text-emerald-300">{campaign.status}</span>
                    <span className="text-sm font-semibold text-sky-300">{campaign.roas}</span>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-300">
                  <span>Spend: {campaign.spend}</span>
                  <span className="inline-flex items-center gap-1 text-[var(--pctg-primary)]">Next action <ArrowRight className="w-3.5 h-3.5" /></span>
                </div>
                <div className="mt-2 text-xs text-slate-400">{campaign.nextAction}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <BrainCircuit className="w-4 h-4 text-violet-300" />
            <PanelLabel info="The AI advisor summarises revenue risk, margin opportunities, and where the next operational decisions should land.">AI business advisor</PanelLabel>
          </div>
          <div className="mt-4 space-y-3">
            {(data?.advisor || []).map((item) => (
              <div key={item.title} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-sm font-medium text-white">{item.title}</div>
                <div className="mt-2 text-xs text-slate-300">{item.detail}</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-[0.95fr_1.05fr]">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-300" />
            <PanelLabel info="The funnel makes it easy to connect intent to action, then to retention — a clear sales pipeline without losing the commercial end goal.">Funnel flow</PanelLabel>
          </div>
          <div className="mt-4 space-y-3">
            {(data?.funnel || []).map((stage) => (
              <div key={stage.stage} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-white">{stage.stage}</span>
                  <span className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{stage.metric}</span>
                </div>
                <div className="mt-2 text-xs text-slate-300">{stage.goal}</div>
                <div className="mt-1 text-[11px] text-slate-500">Creative: {stage.creative}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-amber-300" />
            <PanelLabel info="Retention triggers turn one-off sales into repeat revenue through review requests, photo asks, and win-back offers.">Review & retention engine</PanelLabel>
          </div>
          <div className="mt-4 space-y-3">
            {(data?.retention || []).map((item) => (
              <div key={item.title} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-white">{item.title}</span>
                  <span className="text-[10px] uppercase tracking-[0.12em] text-slate-500">{item.channel}</span>
                </div>
                <div className="mt-2 text-[11px] uppercase tracking-[0.12em] text-slate-500">{item.trigger}</div>
                <div className="mt-2 text-xs text-slate-300">{item.result}</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-sky-300" />
            <PanelLabel info="Search tracking and GBP health show whether your local visibility is moving in the right direction and where the next opportunity sits.">Local SEO & GBP</PanelLabel>
          </div>
          <div className="mt-4 space-y-3">
            {(data?.seo || []).map((item) => (
              <div key={item.title} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div>
                  <div className="text-sm font-medium text-white">{item.title}</div>
                  <div className="mt-1 text-[11px] uppercase tracking-[0.12em] text-slate-500">{item.status}</div>
                </div>
                <div className="text-sm font-semibold text-sky-300">{item.value}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <MessageSquareText className="w-4 h-4 text-pink-300" />
            <PanelLabel info="Support desk work is kept short and operational: identify the customer issue, add priority, and prepare a polished reply quickly.">Support desk</PanelLabel>
          </div>
          <div className="mt-4 space-y-3">
            {(data?.support || []).map((ticket) => (
              <div key={ticket.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">{ticket.id}</span>
                    <span className="text-[11px] uppercase tracking-[0.12em] text-slate-500">{ticket.customer}</span>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-wider ${ticket.priority === 'High' ? 'bg-rose-500/15 text-rose-300' : 'bg-amber-500/15 text-amber-200'}`}>{ticket.priority}</span>
                </div>
                <div className="mt-2 text-sm text-slate-200">{ticket.issue}</div>
                <div className="mt-2 text-xs text-slate-400">{ticket.summary}</div>
                <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/80 p-2 text-xs text-slate-300">{ticket.draftReply}</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <MiniStat icon={CircleDollarSign} label="Revenue" value={overview.weeklyRevenue || '—'} />
        <MiniStat icon={BarChart3} label="Pipeline" value={overview.pipelineValue || '—'} />
        <MiniStat icon={TrendingUp} label="Retention" value={overview.retentionRate || '—'} />
        <MiniStat icon={Sparkles} label="Local rank" value={overview.localRank || '—'} />
      </div>
    </div>
  );
}

function MiniStat({ icon: Icon, label, value }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex items-center gap-2 text-slate-400"><Icon className="w-4 h-4 text-[var(--pctg-primary)]" /> <span className="text-[10px] uppercase tracking-[0.18em]">{label}</span></div>
      <div className="mt-3 text-lg font-semibold text-white">{value}</div>
    </div>
  );
}

function labelFor(key) {
  const labels = {
    weeklyRevenue: 'Weekly revenue',
    pipelineValue: 'Pipeline value',
    liveCampaigns: 'Live campaigns',
    pendingApprovals: 'Pending approvals',
    retentionRate: 'Retention rate',
    issueBacklog: 'Issue backlog',
    localRank: 'Local rank',
  };
  return labels[key] || key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase());
}
