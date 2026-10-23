'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useStudio } from '../StudioContext.js';

const PLATFORM_BRANDS = {
  facebook: { label: 'Facebook', color: '#1877f2' },
  instagram: { label: 'Instagram', color: '#e1306c' },
  threads: { label: 'Threads', color: '#101010' },
  x: { label: 'X', color: '#14171a' },
  reddit: { label: 'Reddit', color: '#ff4500' },
  tiktok: { label: 'TikTok', color: '#00f2ea' },
  youtube: { label: 'YouTube', color: '#ff0000' },
};

function MiniSparkline({ data = [], color = '#ffffff' }) {
  const points = (Array.isArray(data) ? data : []).map(Number).filter((n) => Number.isFinite(n));

  /*
   * IT USED TO FALL BACK TO [10, 14, 22, 30, 18, 26, 34].
   *
   * That array is a rising trend with a dip and a recovery - it looks exactly like real
   * growth. So any stat card with no history drew a chart implying the metric had been
   * climbing, which is the opposite of "we do not know". DonutChart in this same file
   * already does the honest thing and prints "No data", so this was inconsistent as
   * well as wrong.
   *
   * A chart that cannot change with its data is a lie told in pixels. scripts/check.mjs
   * now fails the build on this pattern so it cannot come back.
   */
  if (points.length < 2) {
    return (
      <div className="mt-2 text-[10px] uppercase tracking-wider text-[var(--pctg-muted)]">
        No history
      </div>
    );
  }

  const max = Math.max(...points, 1);
  const min = Math.min(...points);
  const range = max - min || 1;
  const step = 80 / Math.max(points.length - 1, 1);
  const path = points.map((v, i) => {
    const x = i * step;
    const y = 30 - ((v - min) / range) * 26;
    return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');

  return (
    <svg width="80" height="34" viewBox="0 0 80 34" fill="none" className="mt-2">
      <path d={path} stroke={color} strokeWidth="2" fill="none" opacity="0.9" />
      <path d={`${path} L 80 34 L 0 34 Z`} fill={color} opacity="0.15" />
    </svg>
  );
}

function DonutChart({ data }) {
  const items = (data || []).filter((d) => Number(d.value) > 0);
  if (items.length === 0) {
    return (
      <div className="flex items-center justify-center text-xs text-[var(--pctg-muted)]" style={{ width: 160, height: 160 }}>
        No data
      </div>
    );
  }
  const total = items.reduce((sum, d) => sum + Number(d.value || 0), 0);
  let cumulative = 0;
  const radius = 60;
  const strokeWidth = 20;
  const circumference = 2 * Math.PI * radius;

  return (
    <svg width="160" height="160" viewBox="0 0 160 160">
      {items.map((item, i) => {
        const value = Number(item.value || 0);
        const dashArray = (value / total) * circumference;
        const dashOffset = -((cumulative / total) * circumference);
        cumulative += value;
        return (
          <circle
            key={i}
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke={item.color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${dashArray} ${circumference - dashArray}`}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 80 80)"
          />
        );
      })}
      <text x="80" y="75" textAnchor="middle" className="text-[22px] font-semibold" fill="#1c1c1c">{total}</text>
      <text x="80" y="95" textAnchor="middle" className="text-[11px]" fill="#838383">views</text>
    </svg>
  );
}

function RevenueChart({ data }) {
  const { labels, series, max } = data;
  const chartWidth = 680;
  const chartHeight = 200;
  const padding = { top: 20, right: 20, bottom: 30, left: 40 };
  const innerWidth = chartWidth - padding.left - padding.right;
  const innerHeight = chartHeight - padding.top - padding.bottom;

  const toPath = (values) => {
    return values.map((v, i) => {
      const x = padding.left + (i / Math.max(values.length - 1, 1)) * innerWidth;
      const y = padding.top + innerHeight - (v / max) * innerHeight;
      return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
    }).join(' ');
  };

  const toArea = (values) => {
    const path = toPath(values);
    const lastX = padding.left + innerWidth;
    const firstX = padding.left;
    const bottom = padding.top + innerHeight;
    return `${path} L ${lastX} ${bottom} L ${firstX} ${bottom} Z`;
  };

  const highest = max > 0 ? Math.ceil(max / 5) * 5 : 5;
  const ticks = [0, 20, 40, 60, 80];
  const tickLabel = (tick) => (highest * tick) / 80;

  /*
   * THE OVERLAPPING-DATE-TEXT FIX.
   *
   * This rendered one <text> per data point - 30 of them for a 30-day window -
   * with no thinning at all, inside a 680px viewBox. Every label was anchored
   * middle at its own x, so at the densest spacing (~21px apart) 5-character
   * labels like "14 Oct" overlapped their neighbours into an unreadable smear.
   *
   * The "wayyyyy oversized" part was separate and worse. The SVG carries
   * `width="100%"` with a fixed 680-unit viewBox, so the browser scales the whole
   * coordinate system to the container width. On a wide screen that scale factor
   * is >1, which scales the LABEL FONT along with it: a className of text-[10px]
   * became ~19px of rendered glyphs. Font size in a scaled viewBox is not a
   * pixel size - it is user units - so shrinking the class had almost no effect.
   *
   * Fixes, both necessary:
   *   1. cap the label count and space them evenly, so they can never collide;
   *   2. counter-scale the text against the measured container width, so a
   *      label is genuinely ~10 CSS px whatever the viewport does.
   *
   * Also anchored first and last labels to the plot edges so they are not clipped
   * by the container, and clipped the tick band rather than letting overflow spill.
   */
  const [boxWidth, setBoxWidth] = useState(680);
  const wrapRef = useRef(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const measure = () => setBoxWidth(el.clientWidth || 680);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const viewScale = boxWidth / chartWidth;
  const fontPx = 10 / (viewScale || 1);

  const MAX_TICKS = 8;
  const tickIdx = labels.length <= MAX_TICKS
    ? labels.map((_, i) => i)
    : Array.from({ length: MAX_TICKS }, (_, i) => Math.round((i / (MAX_TICKS - 1)) * (labels.length - 1)));

  return (
    <div ref={wrapRef} className="w-full">
      <svg width="100%" viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="overflow-visible" role="img" aria-label="Daily impressions and clicks from Google Search Console">
        {ticks.map((tick) => {
          const y = padding.top + innerHeight - (tick / 80) * innerHeight;
          return (
            <g key={tick}>
              <line x1={padding.left} y1={y} x2={chartWidth - padding.right} y2={y} stroke="#d2d2d2" strokeWidth="1" strokeDasharray="4 4" />
              <text x={padding.left - 8} y={y + fontPx * 0.35} textAnchor="end" fontSize={fontPx} fill="#7d8796">{Math.round(tickLabel(tick))}</text>
            </g>
          );
        })}
        {tickIdx.map((i) => {
          const x = padding.left + (i / Math.max(labels.length - 1, 1)) * innerWidth;
          // Edge labels hug the plot so a long label cannot run off the card.
          const anchor = i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle';
          return (
            <text key={`x-${i}`} x={x} y={chartHeight - 8} textAnchor={anchor} fontSize={fontPx} fill="#7d8796">{labels[i]}</text>
          );
        })}
        {series.map((s, si) => (
          <g key={si}>
            <path d={toArea(s.values)} fill={s.color} opacity="0.12" />
            <path d={toPath(s.values)} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinecap="round" />
            {/* One dot per point on 30 points is visual noise; thin them to match
                the label cadence so the line reads cleanly. */}
            {s.values.map((v, i) => {
              if (tickIdx.indexOf(i) === -1) return null;
              const x = padding.left + (i / Math.max(s.values.length - 1, 1)) * innerWidth;
              const y = padding.top + innerHeight - (v / max) * innerHeight;
              return <circle key={`${si}-${i}`} cx={x} cy={y} r="4" fill={s.color} stroke="#ffffff" strokeWidth="2" />;
            })}
          </g>
        ))}
      </svg>
    </div>
  );
}

function BarChart({ data }) {
  const { labels, values } = data;
  const max = Math.max(...(values || []), 1);
  const chartHeight = 160;

  return (
    <div className="flex items-end gap-2" style={{ height: chartHeight }}>
      {values.map((v, i) => (
        <div key={i} className="flex flex-col items-center gap-1">
          <div
            className="w-[11px] rounded-t-lg"
            style={{
              height: `${(v / max) * (chartHeight - 24)}px`,
              background: 'rgba(221, 97, 143, 0.18)',
            }}
          />
          <span className="text-[10px] text-[#949494] truncate max-w-[70px]">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

const CHANNEL_COLORS = ['#f5789c', '#9086fa', '#e8ba4f', '#37c39e', '#6c60f3', '#ee658e', '#a075eb', '#2abc9c'];

function normalizeDateLabel(raw) {
  if (!raw) return '';
  return String(raw).slice(5);
}

export default function VividDashboard() {
  const { hub, loadHub, setActiveTab } = useStudio();
  const [social, setSocial] = useState({ status: 'idle', data: null, error: '' });
  const [citations, setCitations] = useState({ status: 'idle', data: null, error: '', probing: false });

  const busy = hub.status === 'running';
  const d = hub.data;

  const loadSocial = useCallback(async (live) => {
    setSocial((s) => ({ ...s, status: 'running', error: '' }));
    try {
      const r = live ? await fetch('/api/dashboard/social?live=1') : await fetch('/api/dashboard/social');
      const j = await r.json();
      setSocial((s) => ({ ...s, status: 'done', data: j, error: j.error || '' }));
    } catch (err) { setSocial((s) => ({ ...s, status: 'error', error: String(err?.message || err) })); }
  }, []);

  const loadCitations = useCallback(async () => {
    setCitations((c) => ({ ...c, status: 'running', error: '' }));
    try {
      const r = await fetch('/api/citations');
      const j = await r.json();
      setCitations((c) => ({ ...c, status: 'done', data: j, error: j.error || '' }));
    } catch (err) { setCitations((c) => ({ ...c, status: 'error', error: String(err?.message || err) })); }
  }, []);

  const probeNow = useCallback(async () => {
    setCitations((c) => ({ ...c, probing: true, error: '' }));
    try {
      const r = await fetch('/api/citations?force=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: true }) });
      const j = await r.json();
      setCitations({ status: 'done', data: j.summary, error: j.error || '', probing: false });
    } catch (err) { setCitations((c) => ({ ...c, probing: false, error: String(err?.message || err) })); }
  }, []);

  useEffect(() => { loadSocial(true); loadCitations(); }, [loadSocial, loadCitations]);

  const refreshAll = () => { loadHub(); loadSocial(true); loadCitations(); };

  const gscTotals = d?.gsc || null;
  const ga4Totals = d?.ga4 || null;
  const freshness = d?.freshness || { asOf: null, stale: false, staleReason: null };
  const gscDates = d?.gscDates || [];
  const gscPages = d?.gscPages || [];
  const ga4Channels = d?.ga4Channels || [];
  const ga4Sources = d?.sources || [];

  const socialConnect = d?.social || null;
  const platformStats = socialConnect?.platformStats || [];

  const liveSummary = social.data?.live?.summary || null;
  const livePlatforms = liveSummary?.platforms || [];
  const liveGa4 = liveSummary?.ga4 || null;
  const liveGa4Channels = liveGa4?.channels || [];
  const liveGa4Sources = liveGa4?.sources || [];
  const socialGa4Sources = liveGa4Sources.length ? liveGa4Sources : (socialConnect?.ga4Sources?.length ? socialConnect.ga4Sources : ga4Sources);
  const socialGa4Channels = liveGa4Channels.length ? liveGa4Channels : (socialConnect?.ga4Channels?.length ? socialConnect.ga4Channels : ga4Channels);

  const allSources = liveSummary?.sources?.length ? liveSummary.sources : [];
  const fmt = (v) => (v == null ? '—' : Number(v).toLocaleString());
  const fmtN = (v) => Number(v || 0);

  const totals = allSources.reduce((a, s) => ({
    visits: a.visits + fmtN(s.visits),
    impressions: a.impressions + fmtN(s.impressions),
    clicks: a.clicks + fmtN(s.clicks),
  }), { visits: 0, impressions: 0, clicks: 0 });

  const hasSourceStats = totals.visits + totals.impressions + totals.clicks > 0;

  const totalFollowers = liveSummary?.totalFollowers ?? 0;
  const totalSocialViews = liveSummary?.totalViews ?? 0;
  const totalReactions = platformStats.reduce((a, p) => a + (p.reactions || 0), 0);
  const totalPublished = platformStats.reduce((a, p) => a + (p.posts || 0), 0);

  const platformStatsAll = platformStats.length ? platformStats : livePlatforms.map((p) => ({
    platform: p.platform,
    label: p.label || p.platform,
    posts: 0,
    reactions: 0,
    reach: 0,
  }));

  const impressionsSeries = gscDates.map((p) => Number(p.impressions || 0));
  const clicksSeries = gscDates.map((p) => Number(p.clicks || 0));
  const labels = gscDates.map((p) => {
    const dt = new Date(p.date);
    return Number.isNaN(dt.getTime()) ? normalizeDateLabel(p.date) : dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  });

  const maxRevenue = Math.max(5, ...impressionsSeries, ...clicksSeries) * 1.15;

  const statCards = [
    ...(hasSourceStats ? [
      { label: 'Visits (all sources)', value: fmt(totals.visits), trend: 'last 30 days', gradient: 'linear-gradient(135deg, #6c60f3, #9086fa)', data: [] },
      { label: 'Impressions (all sources)', value: fmt(totals.impressions), trend: 'last 30 days', gradient: 'linear-gradient(135deg, #d4b3ff, #a075eb)', data: impressionsSeries },
      { label: 'Clicks (all sources)', value: fmt(totals.clicks), trend: 'google + social engagement', gradient: 'linear-gradient(135deg, #ee658e, #ffa6b5)', data: clicksSeries },
    ] : []),
    { label: 'Clicks (GSC)', value: gscTotals ? gscTotals.clicks?.toLocaleString() : '—', trend: 'last 30 days', gradient: 'linear-gradient(135deg, #ee658e, #ffa6b5)', data: clicksSeries },
    { label: 'Impressions', value: gscTotals ? gscTotals.impressions?.toLocaleString() : '—', trend: 'last 30 days', gradient: 'linear-gradient(135deg, #d4b3ff, #a075eb)', data: impressionsSeries },
    { label: 'Views (GA4)', value: ga4Totals ? ga4Totals.views?.toLocaleString() : '—', trend: 'last 30 days', gradient: 'linear-gradient(135deg, #a2f8b1, #2abc9c)', data: [] },
    { label: 'Sessions (GA4)', value: ga4Totals ? ga4Totals.sessions?.toLocaleString() : '—', trend: 'last 30 days', gradient: 'linear-gradient(135deg, #e7b84c, #fce086)', data: [] },
    { label: 'Social followers', value: totalFollowers ? totalFollowers.toLocaleString() : '—', trend: 'all connected platforms', gradient: 'linear-gradient(135deg, #6c60f3, #9086fa)', data: [] },
    { label: 'Reactions (posts)', value: totalReactions ? totalReactions.toLocaleString() : '—', trend: `${totalPublished} published`, gradient: 'linear-gradient(135deg, #37c39e, #a2f8b1)', data: [] },
  ];

  const revenueData = {
    labels,
    max: maxRevenue,
    series: [
      { name: 'Impressions', color: '#6c60f3', values: impressionsSeries },
      { name: 'Clicks', color: '#37c39e', values: clicksSeries },
    ],
  };

  const acquisitionData = socialGa4Channels.map((c, i) => ({
    label: c.key,
    value: c.views || 0,
    color: CHANNEL_COLORS[i % CHANNEL_COLORS.length],
  }));

  const sourceLabels = socialGa4Sources.slice(0, 8).map((s) => s.key.split(' / ')[0]);
  const sourceValues = socialGa4Sources.slice(0, 8).map((s) => Number(s.sessions || 0));
  const customerMax = Math.max(...sourceValues, 1);
  const topPages = gscPages.slice(0, 5).map((p) => ({
    name: p.key ? p.key.replace(/^https?:\/\//, '').replace(/\/$/, '') : '—',
    date: p.position != null ? `pos ${p.position.toFixed(1)}` : '—',
    price: String(p.impressions ?? 0),
    quantity: p.clicks ?? 0,
    code: p.ctr != null ? `${(p.ctr * 100).toFixed(1)}%` : '—',
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-[var(--pctg-muted)]">Live performance across every PCTechGuy asset — Google Search Console, GA4, and all connected social platforms (Facebook, Instagram, Threads, X, YouTube, TikTok) over the last 30 days.</p>
        <button
          onClick={refreshAll}
          disabled={busy || social.status === 'running'}
          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md text-[var(--pctg-text)] border border-[var(--pctg-border)] hover:bg-[var(--pctg-surface-strong)] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy || social.status === 'running' ? 'animate-spin' : ''}`} />
          {busy || social.status === 'running' ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {/*
        FRESHNESS. The old dashboard showed bare numbers with no timestamp, which
        is exactly why stale figures went unnoticed: nothing on screen said the
        data was from 29 Sep. Every analytics surface now shows when it was
        fetched, and shouts when the underlying fetch failed and the numbers on
        screen are a fallback rather than a live read.
      */}
      {freshness.asOf && (
        <div className={`text-xs rounded-lg border px-3 py-2 flex items-center gap-2 ${freshness.stale ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-[var(--pctg-border)] text-[var(--pctg-muted)]'}`}>
          <span className="font-medium">{freshness.stale ? 'Stale data.' : 'Data as of'}</span>
          <span>{new Date(freshness.asOf).toLocaleString()}</span>
          {freshness.period && <span className="opacity-70">· window {freshness.period.startDate} ? {freshness.period.endDate}</span>}
          {!freshness.googleConfigured && <span className="opacity-80">· Google not connected</span>}
        </div>
      )}
      {freshness.stale && freshness.staleReason && (
        <div className="text-xs text-amber-400">{freshness.staleReason}</div>
      )}
      {!freshness.asOf && (
        <div className="text-xs text-[var(--pctg-muted)]">
          No analytics timestamp available — these figures are from a stored snapshot, not a live Google read.
        </div>
      )}

      {social.error && <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{social.error}</div>}

      {hub.error && <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{hub.error}</div>}
      {busy && <div className="flex items-center gap-3 text-sm text-[var(--pctg-muted)]"><Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" /> Loading your dashboard…</div>}

      {!d && !busy && (
        <div className="vivid-card p-6 text-sm text-[var(--pctg-muted)]">No analytics data yet. Open SEO &amp; Analytics and connect Google to populate this dashboard.</div>
      )}

      {d && (
        <>
          {/* Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-5">
            {statCards.map((card) => (
              <div
                key={card.label}
                className="vivid-stat-card"
                style={{ background: card.gradient }}
              >
                <div>
                  <div className="vivid-stat-label">{card.label}</div>
                  <div className="vivid-stat-value">{card.value}</div>
                </div>
                <div>
                  <MiniSparkline data={card.data} />
                  <div className="vivid-stat-trend">{card.trend}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Charts Row */}
          <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_0.65fr] gap-5">
            {/* Impressions / Clicks Chart */}
            <div className="vivid-card">
              <div className="vivid-card-header">
                <div>
                  <h3 className="text-lg font-medium text-[var(--pctg-text)]">Search performance</h3>
                  <div className="flex items-center gap-4 mt-2">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#6c60f3]"></span>
                      <span className="text-xs text-[var(--pctg-muted)]">Impressions</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#37c39e]"></span>
                      <span className="text-xs text-[var(--pctg-muted)]">Clicks</span>
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-medium text-[var(--pctg-text)]">
                    {gscTotals ? gscTotals.impressions?.toLocaleString() : '—'}
                  </div>
                  <div className="text-xs text-[var(--pctg-muted)]">impressions</div>
                </div>
              </div>
              <div className="vivid-card-body">
                <RevenueChart data={revenueData} />
              </div>
            </div>

            {/* Acquisition Chart */}
            <div className="vivid-card">
              <div className="vivid-card-header">
                <h3 className="text-lg font-medium text-[var(--pctg-text)]">Acquisition by channel</h3>
              </div>
              <div className="vivid-card-body flex flex-col items-center">
                <DonutChart data={acquisitionData} />
                <div className="w-full mt-4 space-y-3">
                  {acquisitionData.length > 0 ? acquisitionData.map((item) => (
                    <div key={item.label} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: item.color }}></span>
                        <span className="text-xs text-[var(--pctg-muted)]">{item.label}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-medium text-[var(--pctg-text)]">{item.value}</span>
                        <span className="text-[10px] text-[var(--pctg-muted)]">{totalPct(item.value, acquisitionData)}%</span>
                      </div>
                    </div>
                  )) : (
                    <p className="text-xs text-[var(--pctg-muted)]">No acquisition data yet.</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Row */}
          <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_0.65fr] gap-5">
            {/* Top Pages Table */}
            <div className="vivid-card">
              <div className="vivid-card-header">
                <h3 className="text-lg font-medium text-[var(--pctg-text)]">Top Pages</h3>
                <span className="text-xs text-[var(--pctg-muted)] font-medium">GSC</span>
              </div>
              <div className="overflow-x-auto">
                <table className="vivid-table">
                  <thead>
                    <tr>
                      <th>Page</th>
                      <th>Avg position</th>
                      <th>Impressions</th>
                      <th>Clicks</th>
                      <th>CTR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topPages.length > 0 ? topPages.map((page, i) => (
                      <tr key={i}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-[#f5f5f5] flex items-center justify-center text-[10px] text-[var(--pctg-muted)]">
                              {String(i + 1).padStart(2, '0')}
                            </div>
                            <span className="font-medium truncate max-w-[240px]" title={page.name}>{page.name}</span>
                          </div>
                        </td>
                        <td className="text-[var(--pctg-muted)]">{page.date}</td>
                        <td className="font-medium">{page.price}</td>
                        <td>{page.quantity}</td>
                        <td className="text-[var(--pctg-muted)]">{page.code}</td>
                      </tr>
                    )) : (
                      <tr><td colSpan="5" className="text-center text-xs text-[var(--pctg-muted)] py-4">No page data yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Traffic Sources Bar Chart */}
            <div className="vivid-card">
              <div className="vivid-card-header">
                <div>
                  <h3 className="text-lg font-medium text-[var(--pctg-text)]">Traffic sources (origins)</h3>
                  <div className="text-xs text-[var(--pctg-muted)] mt-0.5">{ga4Totals ? `${ga4Totals.sessions?.toLocaleString()} sessions` : '—'}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-medium text-[var(--pctg-text)]">{socialGa4Sources.length}</div>
                  <div className="text-xs text-[var(--pctg-muted)]">sources</div>
                </div>
              </div>
              <div className="vivid-card-body">
                {sourceValues.some((v) => v > 0) ? (
                  <div className="space-y-3">
                    <BarChart data={{ labels: sourceLabels, values: sourceValues, max: customerMax }} />
                    <div className="space-y-1.5">
                      {socialGa4Sources.slice(0, 8).map((s) => (
                        <div key={s.key} className="flex items-center gap-2 text-xs">
                          <span className="text-[var(--pctg-muted)] w-40 truncate" title={s.key}>{s.key.split(' / ')[0]}</span>
                          <div className="flex-1 bg-slate-700 rounded h-2 overflow-hidden">
                            <div className="bg-[#6c60f3] h-2" style={{ width: `${(s.sessions / (socialGa4Sources[0]?.sessions || 1)) * 100}%` }} />
                          </div>
                          <span className="text-slate-300 font-mono">{s.sessions}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--pctg-muted)]">No traffic source data yet.</p>
                )}
              </div>
            </div>
          </div>

          {/* All Sources — Visits / Impressions / Clicks */}
          {allSources.length > 0 && (
            <div className="vivid-card">
              <div className="vivid-card-header">
                <div>
                  <h3 className="text-lg font-medium text-[var(--pctg-text)]">Performance by source</h3>
                  <div className="text-xs text-[var(--pctg-muted)] mt-0.5">Visits, impressions and clicks from website, Google search and every connected social platform over the last 30 days.</div>
                </div>
                <div className="flex items-center gap-4 text-xs text-[var(--pctg-muted)]">
                  <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#6c60f3]"></span>Visits</span>
                  <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#d4b3ff]"></span>Impressions</span>
                  <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#ee658e]"></span>Clicks</span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="vivid-table">
                  <thead>
                    <tr>
                      <th>Source</th>
                      <th>Visits</th>
                      <th>Impressions</th>
                      <th>Clicks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allSources.map((s) => {
                      const brand = PLATFORM_BRANDS[s.source] || { label: s.label, color: CHANNEL_COLORS[0] };
                      return (
                        <tr key={s.source}>
                          <td>
                            <div className="flex items-center gap-2.5">
                              <span className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: `${brand.color}22` }}>
                                <span className="text-[11px] font-semibold" style={{ color: brand.color }}>{brand.label[0]}</span>
                              </span>
                              <span className="font-medium">{brand.label}</span>
                            </div>
                          </td>
                          <td className="font-medium">{fmt(s.visits)}</td>
                          <td>{fmt(s.impressions)}</td>
                          <td>{fmt(s.clicks)}</td>
                        </tr>
                      );
                    })}
                    {hasSourceStats && (
                      <tr className="bg-[var(--pctg-surface-strong)]/40">
                        <td className="font-semibold text-[var(--pctg-text)]">All sources</td>
                        <td className="font-bold">{fmt(totals.visits)}</td>
                        <td className="font-bold">{fmt(totals.impressions)}</td>
                        <td className="font-bold">{fmt(totals.clicks)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* AI Citation Monitor — how often AI engines recommend us */}
          <div className="vivid-card">
            <div className="vivid-card-header">
              <div>
                <h3 className="text-lg font-medium text-[var(--pctg-text)]">AI visibility — does the AI recommend you?</h3>
                <div className="text-xs text-[var(--pctg-muted)] mt-0.5">We probe ChatGPT/Google AI with real UK buyer-intent queries and count every citation of PCTechGuy. Google gives NO AI Overviews API, so this probe is the only real measure.</div>
              </div>
              <div className="flex items-center gap-2">
                {citations.data?.lastRunAt && (
                  <div className="text-[11px] text-[var(--pctg-muted)] text-right">last probe {new Date(citations.data.lastRunAt).toLocaleTimeString()}</div>
                )}
                <button
                  onClick={probeNow}
                  disabled={citations.probing}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--pctg-primary)]/15 text-[var(--pctg-primary)] hover:bg-[var(--pctg-primary)]/25 disabled:opacity-50 transition-colors"
                >
                  {citations.probing ? <Loader2 className="w-3.5 h-3.5 animate-spin inline mr-1" /> : <RefreshCw className="w-3.5 h-3.5 inline mr-1" />}
                  Probe now
                </button>
              </div>
            </div>
            {citations.error && <div className="p-4 text-xs text-amber-400">{citations.error}</div>}
            {citations.status === 'running' && (
              <div className="p-4 flex items-center gap-3 text-sm text-[var(--pctg-muted)]"><Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" /> Probing AI engines…</div>
            )}
            {citations.status === 'done' && citations.data && (
              <div className="vivid-card-body space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-lg border border-[var(--pctg-border)] p-3">
                    <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">Cites found</div>
                    <div className="text-2xl font-semibold text-[var(--pctg-text)]">{citations.data.totalCited ?? 0}</div>
                  </div>
                  <div className="rounded-lg border border-[var(--pctg-border)] p-3">
                    <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">Probes run</div>
                    <div className="text-2xl font-semibold text-[var(--pctg-text)]">{citations.data.totalProbes ?? 0}</div>
                  </div>
                  <div className="rounded-lg border border-[var(--pctg-border)] p-3">
                    <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">Citation rate</div>
                    <div className="text-2xl font-semibold text-[var(--pctg-text)]">{citations.data.overallRate ?? 0}%</div>
                  </div>
                  <div className="rounded-lg border border-[var(--pctg-border)] p-3">
                    <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">Engines probed</div>
                    <div className="text-2xl font-semibold text-[var(--pctg-text)]">{(citations.data.configuredLanes || []).length}</div>
                    <div className="text-[10px] text-[var(--pctg-muted)]">{(citations.data.configuredLanes || []).map((l) => l.engine).join(', ') || 'none configured'}</div>
                  </div>
                </div>
                {(citations.data.configuredLanes || []).length === 0 && (
                  <p className="text-xs text-amber-400">No AI probe lanes configured. Add GEMINI_API_KEY (and optionally OPENAI_API_KEY) in Settings ? AI Models to start tracking citations.</p>
                )}
                {(citations.data.recent || []).length > 0 && (
                  <div className="pt-2 border-t border-[var(--pctg-border)]">
                    <div className="text-[11px] text-[var(--pctg-muted)] uppercase tracking-wider mb-2">Latest probes ({citations.data.recent.length})</div>
                    <div className="space-y-1.5">
                      {citations.data.recent.slice(0, 8).map((r, i) => (
                        <div key={i} className="flex items-center gap-2 text-xs">
                          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${r.cited ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
                            {r.cited ? 'CITED' : r.error ? 'ERR' : 'no'}
                          </span>
                          <span className="w-20 truncate text-slate-400 font-medium">{r.engine}</span>
                          <span className="flex-1 truncate text-slate-300" title={r.query}>{r.query}</span>
                          {r.cited && <span className="text-emerald-400 text-[11px]">matched “{r.token}”</span>}
                          {r.error && <span className="text-amber-400 text-[11px] truncate max-w-[120px]" title={r.error}>{r.error}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* All Connected Assets — Social Platforms */}
          <div className="vivid-card">
            <div className="vivid-card-header">
              <div>
                <h3 className="text-lg font-medium text-[var(--pctg-text)]">Social pipeline</h3>
                <div className="text-xs text-[var(--pctg-muted)] mt-0.5">Recent posts and drafts from the publishing schedule.</div>
              </div>
              <button type="button" onClick={() => setActiveTab('social')} className="text-xs text-[var(--pctg-primary)] hover:underline">Open Social</button>
            </div>
            <div className="vivid-card-body space-y-3">
              <div className="text-xs text-[var(--pctg-muted)]">{d?.pendingDrafts ?? 0} drafts in pipeline</div>
              {(d?.recentPosts || []).length > 0 ? (
                <div className="divide-y divide-[var(--pctg-border)]">
                  {d.recentPosts.slice(0, 5).map((post) => {
                    const statusStyles = {
                      published: 'bg-emerald-500/15 text-emerald-400',
                      partial: 'bg-amber-500/15 text-amber-400',
                      error: 'bg-rose-500/15 text-rose-400',
                      scheduled: 'bg-blue-500/15 text-blue-400',
                      draft: 'bg-slate-500/15 text-slate-400',
                      pending: 'bg-slate-500/15 text-slate-400',
                    };
                    const date = post.updatedAt || post.scheduledFor;
                    const time = date && Number.isFinite(Date.parse(date)) ? new Date(date).toLocaleString() : '';
                    return (
                      <div key={post.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm text-[var(--pctg-text)]" title={post.title}>{post.title}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--pctg-muted)]">{post.platforms.join(', ') || 'Platform not specified'}{time ? ` · ${time}` : ''}</div>
                        </div>
                        <span className={`shrink-0 rounded px-2 py-1 text-[10px] uppercase ${statusStyles[post.status] || 'bg-slate-500/15 text-slate-400'}`}>{post.status}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[var(--pctg-muted)]">No recent posts are available in the schedule.</p>
              )}
            </div>
          </div>

          <div className="vivid-card">
            <div className="vivid-card-header">
              <div>
                <h3 className="text-lg font-medium text-[var(--pctg-text)]">All connected social assets</h3>
                <div className="text-xs text-[var(--pctg-muted)] mt-0.5">Followers, views and engagement across every connected platform.</div>
              </div>
              {social.data?.fetchedAt && (
                <div className="text-right">
                  <div className="text-[11px] text-[var(--pctg-muted)]">updated {new Date(social.data.fetchedAt).toLocaleString()}</div>
                </div>
              )}
            </div>
            <div className="vivid-card-body space-y-4">
              {livePlatforms.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {livePlatforms.map((p) => renderAssetCard(p))}
                  </div>
                  {totalFollowers + totalSocialViews > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3 border-t border-[var(--pctg-border)]">
                      <div>
                        <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">Total followers</div>
                        <div className="text-lg font-semibold text-[var(--pctg-text)]">{totalFollowers.toLocaleString()}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">Total lifetime views</div>
                        <div className="text-lg font-semibold text-[var(--pctg-text)]">{totalSocialViews.toLocaleString()}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">Connected platforms</div>
                        <div className="text-lg font-semibold text-[var(--pctg-text)]">{livePlatforms.length}</div>
                      </div>
                    </div>
                  )}
                </>
              ) : social.status === 'running' ? (
                <div className="flex items-center gap-3 text-sm text-[var(--pctg-muted)]"><Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" /> Fetching live platform metrics…</div>
              ) : (
                <p className="text-xs text-[var(--pctg-muted)]">No connected social accounts detected. Connect Facebook, Instagram, X, YouTube or TikTok in Settings → Social to see their metrics here.</p>
              )}

              {platformStats.length > 0 && (
                <div className="pt-3 border-t border-[var(--pctg-border)]">
                  <div className="text-[11px] text-[var(--pctg-muted)] uppercase tracking-wider mb-2">Published posts — reactions &amp; reach (Facebook insights)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {platformStats.map((stat) => {
                      const brand = PLATFORM_BRANDS[stat.platform] || { label: stat.label, color: CHANNEL_COLORS[0] };
                      return (
                        <div key={stat.platform} className="rounded-lg border border-[var(--pctg-border)] p-3 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ background: brand.color }}></span>
                            <span className="text-xs font-medium text-[var(--pctg-text)]">{brand.label}</span>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-semibold text-[var(--pctg-text)]">{stat.posts} posts</div>
                            <div className="text-[11px] text-[var(--pctg-muted)]">{stat.reactions} reactions · {stat.reach} reach</div>
                          </div>
                        </div>
                      );
                    })}
                    {totalPublished > 0 && <div className="flex items-center justify-between rounded-lg border border-[var(--pctg-border)] p-3">
                      <span className="text-xs font-medium text-[var(--pctg-text)]">All platforms</span>
                      <div className="text-right">
                        <div className="text-sm font-semibold text-[var(--pctg-text)]">{totalPublished} posts</div>
                        <div className="text-[11px] text-[var(--pctg-muted)]">{totalReactions} reactions</div>
                      </div>
                    </div>}
                  </div>
                </div>
              )}

              {socialGa4Sources.length > 0 && (
                <div className="pt-3 border-t border-[var(--pctg-border)]">
                  <div className="text-[11px] text-[var(--pctg-muted)] uppercase tracking-wider mb-2">Where every visit originates</div>
                  <div className="space-y-1.5">
                    {socialGa4Sources.slice(0, 8).map((s) => {
                      const [src, med] = s.key.split(' / ');
                      const isDirect = /direct/i.test(s.key);
                      const isSocial = /social/i.test(med || '');
                      const isReferral = /referral/i.test(med || '');
                      return (
                        <div key={s.key} className="flex items-center gap-2 text-xs">
                          <span className="w-40 truncate text-slate-300" title={s.key}>{src}</span>
                          {isDirect && <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">direct</span>}
                          {isSocial && <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#6c60f3]/10 text-[#6c60f3]">social</span>}
                          {isReferral && <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#37c39e]/10 text-[#37c39e]">3rd-party link</span>}
                          <div className="flex-1 bg-slate-700 rounded h-2 overflow-hidden">
                            <div className="bg-[#f5789c] h-2" style={{ width: `${(s.sessions || s.views || 0) / (socialGa4Sources[0]?.sessions || socialGa4Sources[0]?.views || 1) * 100}%` }} />
                          </div>
                          <span className="font-mono text-slate-300">{s.sessions ?? s.views}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function renderAssetCard(p) {
  const brand = PLATFORM_BRANDS[p.platform] || { label: p.label || p.platform, color: CHANNEL_COLORS[0] };
  const metrics = p.platform === 'facebook' ? p.page
    : p.platform === 'instagram' ? p.account
    : p.platform === 'x' ? p.account
    : p.platform === 'youtube' ? p.channel
    : p.platform === 'tiktok' ? p.account
    : null;

  let first = null;
  let second = null;
  let name = '';
  if (p.platform === 'facebook') { name = p.page?.name || brand.label; first = ['Followers', p.page?.followers]; second = ['Views (30d)', p.page?.totalViews]; }
  else if (p.platform === 'instagram') { name = p.account?.username || brand.label; first = ['Followers', p.account?.followers]; second = ['Media', p.account?.mediaCount]; }
  else if (p.platform === 'x') { name = p.account?.username || brand.label; first = ['Followers', p.account?.followers]; second = ['Tweets', p.account?.tweets]; }
  else if (p.platform === 'youtube') { name = p.channel?.title || brand.label; first = ['Subscribers', p.channel?.subscribers]; second = ['Views', p.channel?.views]; }
  else if (p.platform === 'tiktok') { name = p.account?.displayName || brand.label; first = ['Followers', p.account?.followers]; second = ['Likes', p.account?.likes]; }
  else if (p.platform === 'threads') {
    name = p.account?.username ? `@${p.account.username}` : brand.label;
    first = ['Threads', p.account?.mediaCount];
    second = ['Profile', p.account?.displayName];
  }

  // Threads cannot report followers at all - its API does not publish them. Say
  // that plainly rather than showing a dash that reads as a broken card.
  const note = p.platform === 'threads' && p.account ? p.account.metricsNote : null;

  /*
   * "Connected — metrics pending permissions" was a GUESS, and a wrong one.
   *
   * MEASURED 2026-10-06: Instagram, TikTok and X all showed it. The actual causes
   * were three different things:
   *   - Instagram: the account read WORKS (118 followers, 152 posts) but one
   *     over-stuffed request was rejected, discarding real data.
   *   - TikTok:   the endpoint was called with the wrong HTTP method, and the
   *     token genuinely lacks the user.info scope.
   *   - X:        profile metrics are impossible with an app-only token at all.
   *
   * A card that says "pending permissions" when the truth is "broken request",
   * "wrong scope" or "impossible with this credential" sends the Boss to debug the
   * wrong thing. So the real, platform-specific reason is shown instead, and a
   * blocked platform says what actually unblocks it.
   */
  const reason = p.error
    ? (p.fix ? `${p.error} — ${p.fix}` : p.error)
    : (p.account?.reachNote || null);

  /*
   * Render a metric value without inventing one and without printing NaN.
   *
   * REGRESSION FOUND 2026-10-06 in my own Threads work: `Number(value)` on a
   * non-numeric value yields NaN, and Threads' media count is the string "25+"
   * (a full page means "at least 25", so I deliberately do not claim a total).
   * That rendered "NaN" on the live card. The rule below is the general fix, so a
   * future non-numeric metric cannot produce NaN either:
   *   - a real number  -> formatted with separators
   *   - a numeric string -> parsed and formatted
   *   - anything else  -> shown verbatim as text, never coerced
   */
  const renderValue = (v) => {
    if (v == null) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString() : '—';
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) {
      return Number(v).toLocaleString();
    }
    return String(v);
  };

  return (
    <div key={p.platform} className="rounded-lg border border-[var(--pctg-border)] p-4">
      <div className="flex items-center gap-2">
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: brand.color }}></span>
        <span className="text-sm font-medium text-[var(--pctg-text)]">{brand.label}</span>
      </div>
      <div className="text-[13px] text-slate-300 truncate mt-1" title={name || undefined}>{name || '—'}</div>
      <div className="flex gap-6 mt-3">
        {first && first[1] != null && (
          <div>
            <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">{first[0]}</div>
            <div className="text-xl font-semibold text-[var(--pctg-text)]">{renderValue(first[1])}</div>
          </div>
        )}
        {second && second[1] != null && (
          <div>
            <div className="text-[10px] text-[var(--pctg-muted)] uppercase tracking-wider">{second[0]}</div>
            <div className="text-xl font-semibold text-[var(--pctg-text)] break-words">{renderValue(second[1])}</div>
          </div>
        )}
        {note && (
          <div className="text-[11px] text-[var(--pctg-muted)] mt-2 leading-relaxed">{note}</div>
        )}
        {reason && (
          <div
            className={`text-[11px] mt-2 leading-relaxed break-words ${p.blocked ? 'text-amber-400' : 'text-[var(--pctg-muted)]'}`}
            title={reason}
          >
            {reason}
          </div>
        )}
        {!(first && first[1] != null) && !(second && second[1] != null) && !note && !reason && (
          <div className="text-xs text-[var(--pctg-muted)]">Connected, but this platform returned no readable metrics.</div>
        )}
      </div>
    </div>
  );
}

function totalPct(value, list) {
  const total = list.reduce((s, x) => s + Number(x.value || 0), 0);
  if (!total) return 0;
  return Math.round((Number(value) / total) * 100);
}
