'use client';

import { useEffect, useState } from 'react';
import { BarChart3, BrainCircuit, CalendarClock, CircleDollarSign, Megaphone, MessageSquareText, Search, ShieldCheck, Sparkles, TrendingUp } from 'lucide-react';
import { PanelLabel } from '../StudioUi.js';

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

  const missingComponents = Object.entries({
    BarChart3,
    BrainCircuit,
    CalendarClock,
    CircleDollarSign,
    Megaphone,
    MessageSquareText,
    Search,
    ShieldCheck,
    Sparkles,
    TrendingUp,
    PanelLabel,
  }).filter(([, component]) => component == null).map(([name]) => name);

  if (missingComponents.length > 0) {
    return <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">Ops Center component exports are missing: {missingComponents.join(', ')}</div>;
  }

  if (loading) {
    return <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 text-sm text-slate-300"><Sparkles className="w-4 h-4 animate-pulse text-[var(--pctg-primary)]" /> Loading Ops Center…</div>;
  }

  if (error) {
    return <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">{error}</div>;
  }

  const overview = data?.overview || {};
  const queue = data?.queueHealth || { total: 0, counts: {}, failed: 0, failureCauses: [], newest: [] };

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
            {Object.entries(overview).filter(([key]) => Object.hasOwn(overviewLabels, key)).map(([key, value], index) => (
              <div key={key} className={`rounded-2xl border border-white/10 bg-gradient-to-br ${index % 4 === 0 ? 'from-violet-500/15 to-indigo-500/10' : index % 4 === 1 ? 'from-cyan-500/15 to-sky-500/10' : index % 4 === 2 ? 'from-emerald-500/15 to-teal-500/10' : 'from-amber-500/15 to-orange-500/10'} p-3`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] uppercase tracking-[0.18em] text-slate-400">{overviewLabels[key]}</div>
                  <div className={`h-2.5 w-2.5 rounded-full ${dotFor(key, value)}`} />
                </div>
                <div className="mt-3 text-2xl font-bold text-white">{formatValue(value)}</div>
                {/* THE BARS WERE DECORATIVE. This drew [40,56,48,72,64,88,74] as pixel
                    heights for EVERY metric - so a metric that had never moved showed
                    the same rising chart as one that had. A chart that cannot change
                    with its data is a lie told in pixels, and it is worse than no
                    chart. Replaced by a plain availability line. */}
                <div className="mt-3 text-[11px] leading-relaxed text-slate-500">
                  {noteFor(key, data, overview)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-cyan-300" />
              <PanelLabel info="Every post in the publish queue, grouped by real outcome. This used to show only items with status 'scheduled'|'pending' - statuses that never occur - so it rendered empty while posts were failing.">Campaign ops</PanelLabel>
            </div>
            {queue.failed > 0 && (
              <span className="rounded-full border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-rose-300">
                {queue.failed} failed
              </span>
            )}
          </div>

          {/* THE FAILURE CAUSES, GROUPED. 26 posts failing for one reason reads as a
              fixable bug; 26 identical rows reads as noise, which is how this stayed
              hidden. */}
          {queue.failureCauses?.length > 0 && (
            <div className="mt-4 space-y-2">
              {queue.failureCauses.map((cause, i) => (
                <div key={i} className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                      {cause.count} post(s) - one cause
                    </span>
                    {cause.exampleId && <span className="font-mono text-[10px] text-slate-500">{cause.exampleId}</span>}
                  </div>
                  <div className="mt-1 break-words text-[11px] leading-relaxed text-slate-300">{cause.reason}</div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
            {Object.entries(queue.counts || {}).map(([status, n]) => (
              <span key={status} className={`rounded-full border px-2 py-0.5 ${status === 'error' || status === 'failed' ? 'border-rose-500/40 bg-rose-500/10 text-rose-300' : 'border-slate-700 bg-slate-800/60 text-slate-300'}`}>
                {n} {status}
              </span>
            ))}
            {queue.total === 0 && <span className="text-slate-500">The publish queue is empty.</span>}
          </div>

          <div className="mt-4 space-y-3">
            {(data?.campaigns || []).map((post, ci) => (
              <div key={`${post.id || post.name}-${ci}`} className={`rounded-xl border p-3 ${post.status === 'error' || post.status === 'failed' ? 'border-rose-500/30 bg-rose-950/40' : 'border-slate-800 bg-slate-950/60'}`}>
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-white">{post.name}</div>
                    <div className="mt-1 text-[11px] uppercase tracking-[0.12em] text-slate-500">{post.channel}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-wider ${post.status === 'error' || post.status === 'failed' ? 'border-rose-500/40 bg-rose-500/10 text-rose-300' : 'border-slate-700 bg-slate-800/60 text-slate-300'}`}>{post.status}</span>
                  </div>
                </div>
                {post.scheduledFor && <div className="mt-2 text-[11px] text-slate-500">scheduled {post.scheduledFor}</div>}
                {post.error && <div className="mt-2 break-words text-[11px] leading-relaxed text-rose-300">{post.error}</div>}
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
            {(data?.retention || []).length === 0 && <EmptyNote reason={data?.retentionReason} />}
          </div>
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-cyan-300" />
            <PanelLabel info="Status of the live data sources used by this dashboard. Unverified means data exists but lacks evidence of freshness.">Data source health</PanelLabel>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {Object.entries(data?.dataStatus || {}).map(([source, status]) => (
              <div key={source} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <span className="text-xs text-slate-300">{labelFor(source)}</span>
                <span className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-wider ${status === 'connected' ? 'bg-emerald-500/10 text-emerald-300' : status === 'partial' || status === 'unverified' ? 'bg-amber-500/10 text-amber-300' : 'bg-slate-800 text-slate-400'}`}>{status}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-violet-300" />
            <PanelLabel info="Action queues from the workforce and R&D approval store. Rejected findings remain visible as rejected and are not assigned for implementation.">Workforce & R&D queues</PanelLabel>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
            <MiniStat label="Workforce jobs" value={data?.backlog?.totalJobs ?? '—'} />
            <MiniStat label="Failing jobs" value={data?.backlog?.failing ?? '—'} />
            <MiniStat label="Open findings" value={data?.approvalQueue?.open ?? '—'} />
            <MiniStat label="Stale findings" value={data?.approvalQueue?.stale ?? '—'} />
          </div>
          {data?.approvalQueue?.summary && <p className="mt-3 text-xs leading-relaxed text-slate-400">{data.approvalQueue.summary}</p>}
          {(data?.backlog?.items || []).slice(0, 5).map((item) => (
            <div key={item.id} className="mt-2 rounded-xl border border-rose-500/20 bg-rose-500/5 p-3">
              <p className="text-xs font-medium text-rose-200">{item.name}</p>
              <p className="mt-1 text-[11px] text-slate-400">{item.note}</p>
            </div>
          ))}
          {(data?.approvalQueue?.items || []).slice(0, 5).map((item) => (
            <div key={item.id || item.title} className="mt-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-white">{item.title}</span>
                <span className="shrink-0 text-[10px] uppercase tracking-wider text-slate-400">{item.lane}</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{item.nextAction}</p>
            </div>
          ))}
          {(data?.approvalQueue?.items || []).length === 0 && <EmptyNote reason={data?.approvalQueue?.reason || 'No open R&D findings.'} />}
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-300" />
            <PanelLabel info="Outreach and partnership counts from their source stores, plus a small sample of the competitor research records feeding this dashboard.">Business development & competitor feed</PanelLabel>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <MiniStat label="Ready outreach" value={data?.pipelineActivity?.ready ?? '—'} />
            <MiniStat label="Sent outreach" value={data?.pipelineActivity?.sent ?? '—'} />
            <MiniStat label="Partnerships" value={data?.pipelineActivity?.partnerships ?? '—'} />
          </div>
          <p className="mt-3 text-[11px] text-slate-500">Source: {data?.pipelineActivity?.source || 'not reported'}{data?.pipelineActivity?.lastSendAt ? ` · last send ${data.pipelineActivity.lastSendAt}` : ''}</p>
          <div className="mt-3 space-y-2">
            {(data?.competitorIntel?.items || []).slice(0, 5).map((item, index) => (
              <div key={`${item.source}-${index}`} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500">{item.source}</span>
                  <span className="text-[10px] text-slate-400">{item.engagements} engagements</span>
                </div>
                <p className="mt-1 text-xs text-slate-200">{item.title}</p>
              </div>
            ))}
            {(data?.competitorIntel?.items || []).length === 0 && <EmptyNote reason="No competitor research items are available." />}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-300" />
            <PanelLabel info="Supplier feed coverage is based on price verification stamps, not merely whether a scraped number exists.">Supplier feed quality</PanelLabel>
          </div>
          {data?.supplierIntel ? (
            <>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <MiniStat label="Tracked" value={data.supplierIntel.tracked} />
                <MiniStat label="Priced" value={data.supplierIntel.priced} />
                <MiniStat label="Verified" value={data.supplierIntel.verified} />
              </div>
              <div className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-200">{data.supplierIntel.verdict}</div>
            </>
          ) : <EmptyNote reason="Supplier feed details were not returned by /api/ops." />}
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-sky-300" />
            <PanelLabel info="Your tracked competitor domains and what has been captured from them. A Google Business Profile position is NOT shown: there is no GBP connection or rank tracker in this app, so any rank figure would be invented.">Local SEO & GBP</PanelLabel>
          </div>
          <div className="mt-4 space-y-3">
            {(data?.seo || []).map((item) => (
              <div key={item.title} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white">{item.title}</div>
                  <div className="mt-1 text-[11px] uppercase tracking-[0.12em] text-slate-500">{item.status}</div>
                </div>
                <div className="text-sm font-semibold text-sky-300">{item.value}</div>
              </div>
            ))}
            {(data?.seo || []).length === 0 && <EmptyNote reason={data?.seoReason} />}
          </div>
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-[11px] leading-relaxed text-slate-500">
            {overview.localRankSummary || 'Local rank: not tracked.'}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2">
            <MessageSquareText className="w-4 h-4 text-pink-300" />
            <PanelLabel info="Your real outstanding correspondence - the outreach queue of staged replies and any send failures. This app has no support-ticket table, so this is correspondence, not a ticketing system.">Support desk</PanelLabel>
          </div>
          <div className="mt-4 space-y-3">
            {(data?.support || []).map((ticket) => (
              <div key={ticket.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-white">{ticket.id}</span>
                    <span className="text-[11px] uppercase tracking-[0.12em] text-slate-500">{ticket.customer}</span>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-wider ${ticket.priority === 'High' ? 'bg-rose-500/15 text-rose-300' : 'bg-slate-800 text-slate-400'}`}>{ticket.priority}</span>
                </div>
                <div className="mt-2 text-sm text-slate-200">{ticket.issue}</div>
                <div className="mt-2 text-xs text-slate-400">{ticket.summary}</div>
              </div>
            ))}
            {(data?.support || []).length === 0 && <EmptyNote reason={data?.supportReason} />}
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

/**
 * AN EMPTY SECTION MUST SAY WHY. A bare empty box reads as "no data exists" when the
 * truth is usually "the thing that fills this has not been set up" - and those two
 * need different actions from the Boss. The reason always travels with the section in
 * the payload; this just refuses to throw it away.
 */
function EmptyNote({ reason }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-[11px] leading-relaxed text-slate-500">
      {reason || 'No data yet, and no reason has been recorded for why. That is itself a gap worth reporting.'}
    </div>
  );
}

function MiniStat({ icon: Icon = BarChart3, label, value }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex items-center gap-2 text-slate-400"><Icon className="w-4 h-4 text-[var(--pctg-primary)]" /> <span className="text-[10px] uppercase tracking-[0.18em]">{label}</span></div>
      <div className="mt-3 text-lg font-semibold text-white">{value}</div>
    </div>
  );
}

const overviewLabels = {
  weeklyRevenue: 'Weekly revenue',
  pipelineValue: 'Pipeline value',
  liveCampaigns: 'Posts in flight',
  failedPosts: 'Failed posts',
  totalPosts: 'Posts tracked',
  pendingApprovals: 'Pending approvals',
  retentionRate: 'Retention rate',
  issueBacklog: 'Issue backlog',
  localRank: 'Local rank',
  hotLeads: 'Hot leads',
  totalLeads: 'Total leads',
  dueFollowups: 'Due follow-ups',
  conversionRate: 'Conversion rate',
};

function labelFor(source) {
  return String(source)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (letter) => letter.toUpperCase());
}

/** Never render a bare boolean or null as if it were a metric. */
function formatValue(v) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v);
}

/**
 * The status dot now means something. It was a hard-coded emerald glow on every tile,
 * so a tile reading "0 failed posts" and a tile reading "26 failed posts" looked
 * identical. Red only where the number is an actual failure.
 */
function dotFor(key, v) {
  if (v === null || v === undefined || v === 0) return 'bg-slate-600';
  if (key === 'failedPosts' || key === 'issueBacklog') return 'bg-rose-400 shadow-[0_0_16px_rgba(251,113,133,0.8)]';
  return 'bg-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.8)]';
}

/**
 * WHY A TILE IS EMPTY, IN WORDS.
 *
 * `revenueAvailable:false` and `revenueReason:"GA4 OAuth was never completed"` were
 * already in the payload and were never rendered - the panel showed "—" and moved on.
 * A missing metric with no stated reason is indistinguishable from a broken one, and
 * the Boss cannot tell which he is looking at.
 */
function noteFor(key, data, overview) {
  switch (key) {
    case 'weeklyRevenue':
      return overview?.revenueAvailable ? '' : (overview?.revenueReason || 'Not available.');
    case 'pipelineValue':
      return overview?.pipelineAvailable ? '' : (overview?.pipelineReason || 'Not available.');
    case 'localRank':
      // SHORT line. The long "showing one would be inventing a number" wording is
      // a justification, and it was being printed under the tile AND in the
      // Local SEO footnote AND in the advisor - three times on one screen.
      // The reasoning lives in the section tooltip instead.
      return overview?.localRankAvailable ? '' : (overview?.localRankSummary || 'Not tracked.');
    case 'failedPosts':
      if (!overview?.failedPosts) return 'None. Nothing has failed to publish.';
      return `${overview.failedPostCauses} distinct cause(s) - see Campaign ops.`;
    case 'retentionRate':
      return overview?.retentionAvailable ? '' : (data?.retentionReason || 'No retention data exists yet.');
    default:
      return '';
  }
}
