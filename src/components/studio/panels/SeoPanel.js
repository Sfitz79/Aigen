'use client';

import { useState, useEffect, useMemo, useCallback, memo } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, Legend } from 'recharts';
import { PanelLabel } from '../StudioUi.js';
import { useStudio } from '../StudioContext.js';
import { Loader2, RefreshCw, ExternalLink, Search, Sparkles, Check, Copy, Trash2 } from 'lucide-react';

export default function SeoPanel() {
  const { backend, copiedId, copyText } = useStudio();
  const [ov, setOv] = useState({ status: 'idle', data: null, error: '' });
  const [days, setDays] = useState(30);
  const [gStatus, setGStatus] = useState(null);
  const [gBanner, setGBanner] = useState('');

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('google') === 'connected') setGBanner('Google connected — refresh the overview to pull your data.');
    if (p.get('google') === 'error') setGBanner(`Google connect failed: ${p.get('msg') || 'unknown error'}`);
  }, []);

  const [audit, setAudit] = useState({ status: 'idle', url: 'https://www.pctechguyonline.com', result: null, error: '', suggesting: false, suggestion: null, suggestionError: '' });

  const [comps, setComps] = useState({ status: 'idle', list: [], error: '', domains: [], domain: '', addMsg: '' });

  const [gaps, setGaps] = useState({ status: 'idle', data: null, error: '' });
  const [digest, setDigest] = useState({ status: 'idle', data: null, error: '' });

  const loadGaps = useCallback(async () => {
    setGaps((s) => ({ ...s, status: 'running', error: '' }));
    try {
      const d = await (await fetch('/api/seo/gaps')).json();
      setGaps((s) => ({ ...s, status: 'done', data: d, error: d.error || '' }));
    } catch (err) { setGaps((s) => ({ ...s, status: 'error', error: String(err?.message || err) })); }
  }, []);

  const loadDigest = useCallback(async (live) => {
    setDigest((s) => ({ ...s, status: 'running', error: '' }));
    try {
      const d = await (await fetch(`/api/analytics/digest?days=${days}${live ? '&live=1' : ''}`)).json();
      if (d.error) setDigest((s) => ({ ...s, status: 'error', error: d.error }));
      else setDigest((s) => ({ ...s, status: 'done', data: d }));
    } catch (err) { setDigest((s) => ({ ...s, status: 'error', error: String(err?.message || err) })); }
  }, [days]);

  const loadOverview = useCallback(async (live) => {
    setOv((s) => ({ ...s, status: 'running', error: '' }));
    try {
      const d = await (await fetch(`/api/seo/overview?days=${days}${live ? '' : '&cache=1'}`)).json();
      if (d.error) setOv((s) => ({ ...s, status: 'error', error: d.error }));
      else setOv((s) => ({ ...s, status: 'done', data: d }));
    } catch (err) { setOv((s) => ({ ...s, status: 'error', error: String(err?.message || err) })); }
  }, [days]);

  const loadComps = useCallback(async (live) => {
    setComps((s) => ({ ...s, status: 'running', error: '' }));
    try {
      const d = await (await fetch(`/api/seo/competitors${live ? '?refresh=1' : ''}`)).json();
      if (d.error) setComps((s) => ({ ...s, status: 'error', error: d.error }));
      else setComps((s) => ({ ...s, status: 'done', list: d.competitors || [], domains: (d.competitors || []).map((c) => c.domain) }));
    } catch (err) { setComps((s) => ({ ...s, status: 'error', error: String(err?.message || err) })); }
  }, []);

  useEffect(() => {
    loadOverview(false);
    loadGaps();
    fetch('/api/seo/domains').then((r) => r.json()).then((d) => setComps((s) => ({ ...s, domains: d.domains || [] }))).catch(() => {});
    loadComps(false);
    fetch('/api/google/status').then((r) => r.json()).then((d) => setGStatus(d.status)).catch(() => {});
  }, [loadComps, loadGaps, loadOverview]);

  useEffect(() => { loadOverview(false); }, [days, loadOverview]);

  const runAudit = useCallback(async () => {
    if (!audit.url.trim()) return;
    setAudit((s) => ({ ...s, status: 'running', error: '', suggestion: null, suggestionError: '' }));
    try {
      const d = await (await fetch(`/api/seo/audit?url=${encodeURIComponent(audit.url.trim())}`)).json();
      if (d.error) setAudit((s) => ({ ...s, status: 'error', error: d.error }));
      else setAudit((s) => ({ ...s, status: 'done', result: d.audit }));
    } catch (err) { setAudit((s) => ({ ...s, status: 'error', error: String(err?.message || err) })); }
  }, [audit.url]);

  const suggestEdits = useCallback(async () => {
    setAudit((s) => ({ ...s, suggesting: true, suggestionError: '' }));
    try {
      const pageMetric = ov.data?.gsc?.pages?.find((p) => p.key === audit.result?.url);
      const metrics = pageMetric ? { clicks: pageMetric.clicks, impressions: pageMetric.impressions, ctr: pageMetric.ctr, position: pageMetric.position } : null;
      const d = await (await fetch('/api/seo/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audit: audit.result, metrics }) })).json();
      if (d.error) setAudit((s) => ({ ...s, suggesting: false, suggestionError: d.error }));
      else setAudit((s) => ({ ...s, suggesting: false, suggestion: d.suggestion }));
    } catch (err) { setAudit((s) => ({ ...s, suggesting: false, suggestionError: String(err?.message || err) })); }
  }, [audit.result, ov.data?.gsc?.pages]);

  const addDomain = useCallback(async () => {
    if (!comps.domain.trim()) return;
    const d = await (await fetch('/api/seo/domains', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ domain: comps.domain }) })).json();
    setComps((s) => ({ ...s, addMsg: d.error || 'Added.', domain: d.error ? s.domain : '' }));
    if (!d.error) loadComps(true);
  }, [comps.domain, loadComps]);

  const removeDomain = useCallback(async (domain) => {
    await fetch(`/api/seo/domains?domain=${encodeURIComponent(domain)}`, { method: 'DELETE' });
    setComps((s) => ({ ...s, domains: s.domains.filter((d) => d !== domain), list: s.list.filter((c) => c.domain !== domain) }));
  }, []);

  const noGoogle = useMemo(() => ov.status === 'done' && ov.data && !ov.data.googleConfigured, [ov.data, ov.status]);

  const Stat = memo(function Stat({ label, value }) {
    return (
      <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
        <div className="text-[10px] text-slate-500 uppercase tracking-wider">{label}</div>
        <div className="text-xl font-semibold text-slate-200 mt-1">{value}</div>
      </div>
    );
  });

  const perfColor = useCallback((n) => (n == null ? 'text-slate-500' : n >= 90 ? 'text-emerald-400' : n >= 50 ? 'text-amber-400' : 'text-rose-400'), []);
  const perfBar = useCallback((n) => (n == null ? '#334155' : n >= 90 ? '#34d399' : n >= 50 ? '#fbbf24' : '#fb7185'), []);

  const FmtMetric = memo(function FmtMetric({ lab, field }) {
    const v = lab?.value != null ? `${lab.value}${lab.unit || ''}` : '—';
    const title = field ? `Field data: ${field.display || ''}` : undefined;
    return <span className="font-mono" title={title}>{v}</span>;
  });

  const pageSpeedRows = useMemo(() => {
    const data = ov.data?.pagespeed;
    if (!data || data.configured === false) return [];
    const rows = [];
    for (const s of [data.mobile, data.desktop]) {
      if (!s) continue;
      if (s.error) { rows.push({ strategy: s.strategy, error: s.error }); continue; }
      rows.push({ strategy: s.strategy, scores: s.scores, lab: s.lab, field: s.field, timestamp: s.timestamp });
    }
    return rows;
  }, [ov.data?.pagespeed]);

  const PageSpeedBlock = memo(function PageSpeedBlock({ data, rows }) {
    if (!data || data.configured === false) {
      return (
        <div className="text-xs text-slate-400 bg-slate-950 border border-slate-800 rounded-lg p-3">
          <span className="text-[11px] text-slate-500 uppercase tracking-wider">Page speed (PageSpeed Insights)</span>
          <p className="mt-1">{data?.error || 'Page speed data unavailable.'}</p>
          <p className="text-[11px] text-slate-500 mt-1">Checks {data?.url || 'your domain'}.{data?.nextAttemptAt && ' Next eligible check: ' + new Date(data.nextAttemptAt).toLocaleString() + '.'}</p>
        </div>
      );
    }
    const scoreNames = [['performance', 'Performance'], ['accessibility', 'Accessibility'], ['best-practices', 'Best practices'], ['seo', 'SEO']];
    return (
      <div>
        <span className="text-[11px] text-slate-400 uppercase tracking-wider">Page speed — {data.url}</span>
        {data.error && <p className="mt-1 text-xs text-amber-400">{data.error}{data.nextAttemptAt && ' Next eligible check: ' + new Date(data.nextAttemptAt).toLocaleString() + '.'}</p>}
        <div className="grid lg:grid-cols-2 gap-4 mt-2">
          {rows.map((r) => (
            <div key={r.strategy} className="border border-slate-800 bg-slate-950 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200 uppercase tracking-wider">{r.strategy === 'mobile' ? 'Mobile' : 'Desktop'}</span>
                <span className={`text-2xl font-bold ${r.scores ? perfColor(r.scores.performance) : 'text-slate-500'}`}>{r.scores?.performance ?? '—'}</span>
              </div>
              {r.timestamp && <p className="text-xs text-slate-400">Audited {new Date(r.timestamp).toLocaleString()}</p>}
              {r.error ? (
                <p className="text-xs text-rose-300">{r.error}</p>
              ) : (
                <>
                  <div className="space-y-2">
                    {scoreNames.map(([k, label]) => (
                      <div key={k} className="flex items-center gap-2 text-xs">
                        <span className="text-slate-400 w-28">{label}</span>
                        <div className="flex-1 bg-slate-800 rounded h-2 overflow-hidden">
                          <div className="h-2 rounded" style={{ width: `${r.scores[k] ?? 0}%`, background: perfBar(r.scores[k]) }} />
                        </div>
                        <span className="text-slate-300 font-mono w-8 text-right">{r.scores[k] ?? '—'}</span>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800">
                    {([
                      ['LCP', r.lab.lcp, r.field.lcp],
                      ['INP', r.lab.inp, r.field.inp],
                      ['CLS', r.lab.cls, r.field.cls],
                      ['FCP', r.lab.fcp, r.field.fcp],
                      ['TBT', r.lab.tbt, null],
                      ['TTFB', r.lab.ttfb, r.field.ttfb],
                    ]).map(([label, lab, field]) => (
                      <div key={label}>
                        <div className="text-[10px] text-slate-500 uppercase tracking-wider">{label}</div>
                        <FmtMetric lab={lab} field={field} />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
        <p className="text-[10px] text-slate-400 mt-1">Field data (LCP·INP·CLS) is real-user experience from the Chrome UX Report when available; lab metrics are from the dated Lighthouse audit.</p>
      </div>
    );
  });

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <PanelLabel>Overview — Search Console &amp; Analytics</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">Rankings and clicks (GSC) · views, referrals and demographics (GA4). Last {days} days.</p>
          </div>
          <div className="flex items-center gap-2">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="bg-slate-950 border border-slate-800 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]">
              {[7, 14, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}
            </select>
            <button onClick={() => loadOverview(true)} disabled={ov.status === 'running'} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
              <RefreshCw className={`w-3.5 h-3.5 ${ov.status === 'running' ? 'animate-spin' : ''}`} /> {ov.status === 'running' ? 'Fetching…' : 'Refresh'}
            </button>
          </div>
        </div>

        {noGoogle && (
          <div className="text-xs text-slate-400 bg-slate-950 border border-slate-800 rounded-lg p-4 space-y-2">
            <p className="font-medium text-slate-300">Connect Google to see live data (free):</p>
            {gBanner && <div className={`rounded-lg p-2 ${gBanner.startsWith('Google connected') ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border border-rose-500/30 text-rose-300'}`}>{gBanner}</div>}
            {gStatus?.method === 'oauth' && !gStatus.oauthConnected && (
              <div className="bg-slate-900 border border-[var(--pctg-primary)]/40 rounded-lg p-3 space-y-2">
                <p className="text-slate-300">Your OAuth client is set up. Click below to log in with the Google account that owns your Search Console + GA4 properties.</p>
                <a href="/api/google/auth" className="inline-flex items-center gap-2 px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-sm font-medium text-white"><ExternalLink className="w-4 h-4" /> Connect with Google</a>
                <p className="text-[11px] text-slate-500">Make sure the redirect URI <span className="font-mono text-[#8ecbff]">http://localhost:3000/api/google/callback</span> is added to your OAuth client in the Cloud Console.</p>
              </div>
            )}
            {gStatus?.method === 'none' && (
              <ol className="list-decimal ml-4 space-y-1">
                <li>Easiest: <b>service account</b> — IAM &amp; Admin → Service Accounts → create → Keys → JSON, then paste the whole file into Settings. No login flow.</li>
                <li>Or use the <b>OAuth client</b> you created — add its ID + secret in Settings, then use "Connect with Google" here. Enable the Search Console API + Analytics Data API on the project.</li>
                <li>Share read access: Search Console → property → Users → add your service account email or sign in with the owning Google account.</li>
              </ol>
            )}
            {gStatus?.method === 'oauth' && gStatus.oauthConnected && <p className="text-emerald-300">OAuth connected ✓ — press Refresh to pull your data.</p>}
          </div>
        )}

        {ov.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{ov.error}</div>}

        {ov.data?.pagespeed && (
          <PageSpeedBlock data={ov.data.pagespeed} rows={pageSpeedRows} />
        )}

        {ov.data?.gsc && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Stat label="Clicks (GSC)" value={ov.data.gsc.totals.clicks.toLocaleString()} />
              <Stat label="Search appearances" value={ov.data.gsc.totals.impressions.toLocaleString()} />
              <Stat label="Views (GA4)" value={ov.data.ga4?.totals.views?.toLocaleString() ?? '—'} />
              <Stat label="Sessions (GA4)" value={ov.data.ga4?.totals.sessions?.toLocaleString() ?? '—'} />
            </div>

            <div className="grid lg:grid-cols-2 gap-4">
              {ov.data.gsc.dates?.length > 0 && (
                <div className="border border-slate-800 bg-slate-950 rounded-xl p-4">
                  <span className="text-[11px] text-slate-400 uppercase tracking-wider">Search performance — daily</span>
                  <div className="h-48 mt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={ov.data.gsc.dates} margin={{ top: 5, right: 5, bottom: 0, left: -20 }}>
                        <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                        <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(d) => d.slice(5)} minTickGap={20} />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} allowDecimals={false} />
                        <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#e2e8f0' }} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Line type="monotone" dataKey="clicks" stroke="#38bdf8" strokeWidth={2} dot={false} name="Clicks" />
                        <Line type="monotone" dataKey="impressions" stroke="#a78bfa" strokeWidth={2} dot={false} name="Impressions" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
              {ov.data.ga4?.channels?.length > 0 && (
                <div className="border border-slate-800 bg-slate-950 rounded-xl p-4">
                  <span className="text-[11px] text-slate-400 uppercase tracking-wider">Acquisition by channel (GA4)</span>
                  <div className="h-48 mt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={ov.data.ga4.channels} margin={{ top: 5, right: 5, bottom: 0, left: -20 }}>
                        <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                        <XAxis dataKey="key" tick={{ fontSize: 10, fill: '#64748b' }} interval={0} angle={-20} textAnchor="end" height={50} />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} allowDecimals={false} />
                        <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#e2e8f0' }} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="views" fill="#38bdf8" name="Views" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="sessions" fill="#a78bfa" name="Sessions" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>

            <div className="grid lg:grid-cols-2 gap-4">
              <div>
                <span className="text-[11px] text-slate-400 uppercase tracking-wider">Top queries — ranking monitor</span>
                <table className="w-full text-xs mt-1">
                  <thead><tr className="text-slate-500 text-left border-b border-slate-800"><th className="py-1.5 pr-2 font-medium">Query</th><th className="py-1.5 pr-2 font-medium">Clicks</th><th className="py-1.5 pr-2 font-medium">Pos</th><th className="py-1.5 pr-2 font-medium">Δ</th><th className="py-1.5 font-medium">CTR</th></tr></thead>
                  <tbody>
                    {ov.data.gsc.queries.map((q) => (
                      <tr key={q.key} className="border-b border-slate-800/50">
                        <td className="py-1.5 pr-2 text-slate-300 truncate max-w-[14rem]" title={q.key}>{q.key}</td>
                        <td className="py-1.5 pr-2 text-slate-200">
                          {q.clicks}
                          {q.clicksDelta != null && q.clicksDelta !== 0 && (
                            <span className={`ml-1 font-mono ${q.clicksDelta > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{q.clicksDelta > 0 ? '+' : ''}{q.clicksDelta}</span>
                          )}
                        </td>
                        <td className="py-1.5 pr-2">
                          <span className={`font-mono ${q.position <= 3 ? 'text-emerald-300' : q.position <= 10 ? 'text-amber-300' : 'text-slate-400'}`}>{q.position.toFixed(1)}</span>
                        </td>
                        <td className="py-1.5 pr-2">
                          {q.positionDelta != null ? (
                            <span className={`font-mono ${q.positionDelta > 0.4 ? 'text-emerald-400' : q.positionDelta < -0.4 ? 'text-rose-400' : 'text-slate-500'}`} title={`Previous period: ${q.prevPosition ?? '—'}`}>
                              {q.positionDelta > 0.4 ? '▲' : q.positionDelta < -0.4 ? '▼' : '·'} {Math.abs(q.positionDelta)}
                            </span>
                          ) : <span className="text-slate-400">·</span>}
                        </td>
                        <td className="py-1.5 text-slate-400">{(q.ctr * 100).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 uppercase tracking-wider">Top pages</span>
                <table className="w-full text-xs mt-1">
                  <thead><tr className="text-slate-500 text-left border-b border-slate-800"><th className="py-1.5 pr-2 font-medium">Page</th><th className="py-1.5 pr-2 font-medium">Clicks</th><th className="py-1.5 font-medium">Pos</th></tr></thead>
                  <tbody>
                    {ov.data.gsc.pages.map((p) => (
                      <tr key={p.key} className="border-b border-slate-800/50">
                        <td className="py-1.5 pr-2 text-slate-300 truncate max-w-[16rem]" title={p.key}>{p.key}</td>
                        <td className="py-1.5 pr-2 text-slate-200">{p.clicks}</td>
                        <td className="py-1.5 text-slate-400">{p.position.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-4">
              <div>
                <span className="text-[11px] text-slate-400 uppercase tracking-wider">Traffic by country (GSC)</span>
                <div className="space-y-1 mt-2">
                  {ov.data.gsc.countries.slice(0, 8).map((c) => (
                    <div key={c.key} className="flex items-center gap-2 text-xs">
                      <span className="text-slate-300 w-24 truncate">{c.key}</span>
                      <div className="flex-1 bg-slate-800 rounded h-2 overflow-hidden">
                        <div className="bg-[var(--pctg-primary)] h-2" style={{ width: `${(c.impressions / ov.data.gsc.countries[0].impressions) * 100}%` }} />
                      </div>
                      <span className="text-slate-400 font-mono w-12 text-right">{c.impressions}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 uppercase tracking-wider">Demographics (GA4)</span>
                <div className="grid grid-cols-2 gap-3 mt-2">
                  <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
                    <span className="text-[10px] text-slate-500 uppercase tracking-wider">Age</span>
                    <div className="space-y-1 mt-2">
                      {(ov.data.ga4?.ages || []).map((a) => (
                        <div key={a.key} className="flex items-center justify-between text-xs">
                          <span className="text-slate-300">{a.key}</span><span className="text-slate-400 font-mono">{a.users}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
                    <span className="text-[10px] text-slate-500 uppercase tracking-wider">Gender</span>
                    <div className="space-y-1 mt-2">
                      {(ov.data.ga4?.genders || []).map((g) => (
                        <div key={g.key} className="flex items-center justify-between text-xs">
                          <span className="text-slate-300">{g.key}</span><span className="text-slate-400 font-mono">{g.users}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <span className="text-[11px] text-slate-400 uppercase tracking-wider">Where your links are visited from (GA4 sources)</span>
              <div className="space-y-1 mt-2">
                {(ov.data.ga4?.sources || []).slice(0, 10).map((s) => (
                  <div key={s.key} className="flex items-center gap-2 text-xs">
                    <span className="text-slate-300 w-56 truncate">{s.key}</span>
                    <div className="flex-1 bg-slate-800 rounded h-2 overflow-hidden">
                      <div className="bg-sky-500 h-2" style={{ width: `${(s.sessions / ov.data.ga4.sources[0].sessions) * 100}%` }} />
                    </div>
                    <span className="text-slate-400 font-mono w-12 text-right">{s.sessions}</span>
                  </div>
                ))}
              </div>
            </div>

            {ov.data?.facebook && (
              <div className="grid lg:grid-cols-2 gap-4">
                <div>
                  <span className="text-[11px] text-slate-400 uppercase tracking-wider">Facebook page{ov.data.facebook.pageName ? ` — ${ov.data.facebook.pageName}` : ''}</span>
                  {ov.data.facebook.configured === false ? (
                    <p className="text-xs text-slate-500 mt-2">Not connected — connect Facebook (Social tab) to show page views and followers here.</p>
                  ) : (
                    <div className="grid grid-cols-3 gap-3 mt-2">
                      <div className="border border-slate-800 bg-slate-950 rounded-lg p-3"><span className="text-[10px] text-slate-500 uppercase tracking-wider">Page views ({days}d)</span><p className="text-xl font-bold text-slate-100 mt-1">{(ov.data.facebook.viewsTotal ?? 0).toLocaleString()}</p></div>
                      <div className="border border-slate-800 bg-slate-950 rounded-lg p-3"><span className="text-[10px] text-slate-500 uppercase tracking-wider">Followers</span><p className="text-xl font-bold text-slate-100 mt-1">{ov.data.facebook.followers != null ? ov.data.facebook.followers.toLocaleString() : '—'}</p></div>
                      <div className="border border-slate-800 bg-slate-950 rounded-lg p-3"><span className="text-[10px] text-slate-500 uppercase tracking-wider">Avg views/day</span><p className="text-xl font-bold text-slate-100 mt-1">{ov.data.facebook.series?.length ? Math.round((ov.data.facebook.viewsTotal || 0) / ov.data.facebook.series.length) : '—'}</p></div>
                    </div>
                  )}
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 uppercase tracking-wider">Daily page views (Facebook)</span>
                  <div className="space-y-1 mt-2">
                    {(ov.data.facebook.series || []).slice(-14).reverse().map((d) => {
                      const maxV = Math.max(1, ...(ov.data.facebook.series || []).map((x) => x.views));
                      return (
                        <div key={d.date} className="flex items-center gap-2 text-xs">
                          <span className="text-slate-300 w-20 font-mono">{d.date}</span>
                          <div className="flex-1 bg-slate-800 rounded h-2 overflow-hidden">
                            <div className="bg-emerald-500 h-2" style={{ width: `${Math.min(100, (d.views / maxV) * 100)}%` }} />
                          </div>
                          <span className="text-slate-400 font-mono w-8 text-right">{d.views}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Webpage analysis &amp; edit suggestions</PanelLabel>
        <div className="flex gap-2">
          <input value={audit.url} onChange={(e) => setAudit((s) => ({ ...s, url: e.target.value }))} placeholder="https://…" className="flex-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <button onClick={runAudit} disabled={audit.status === 'running'} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-md text-xs font-medium flex items-center gap-1.5 disabled:opacity-50">
            {audit.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} Analyse page
          </button>
        </div>
        {audit.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{audit.error}</div>}
        {audit.result && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              <div className="border border-slate-800 bg-slate-950 rounded-lg p-3">
                <div className="text-[10px] text-slate-500 uppercase tracking-wider">SEO score</div>
                <div className={`text-2xl font-bold ${audit.result.score >= 70 ? 'text-emerald-400' : audit.result.score >= 40 ? 'text-amber-400' : 'text-rose-400'}`}>{audit.result.score}</div>
              </div>
              <div className="border border-slate-800 bg-slate-950 rounded-lg p-3"><div className="text-[10px] text-slate-500 uppercase tracking-wider">Title</div><div className="text-sm text-slate-200 mt-1 truncate" title={audit.result.title}>{audit.result.title || '—'}</div></div>
              <div className="border border-slate-800 bg-slate-950 rounded-lg p-3"><div className="text-[10px] text-slate-500 uppercase tracking-wider">Words</div><div className="text-sm text-slate-200 mt-1">{audit.result.wordCount}</div></div>
              <div className="border border-slate-800 bg-slate-950 rounded-lg p-3"><div className="text-[10px] text-slate-500 uppercase tracking-wider">H1s</div><div className="text-sm text-slate-200 mt-1">{audit.result.h1s.length}</div></div>
              <div className="border border-slate-800 bg-slate-950 rounded-lg p-3"><div className="text-[10px] text-slate-500 uppercase tracking-wider">Images</div><div className="text-sm text-slate-200 mt-1">{audit.result.imgCount} <span className="text-rose-400">({audit.result.imgsNoAlt} no alt)</span></div></div>
              <div className="border border-slate-800 bg-slate-950 rounded-lg p-3"><div className="text-[10px] text-slate-500 uppercase tracking-wider">Schema</div><div className="text-sm text-slate-200 mt-1">{audit.result.hasSchema ? '✓' : '✗'}</div></div>
            </div>
            {audit.result.issues.length > 0 && (
              <ul className="text-xs text-amber-200 bg-amber-500/5 border border-amber-500/20 rounded-lg p-3 list-disc ml-4 space-y-1">
                {audit.result.issues.map((i, idx) => <li key={idx}>{i}</li>)}
              </ul>
            )}
            <button onClick={suggestEdits} disabled={audit.suggesting} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md text-xs font-medium flex items-center gap-1.5 disabled:opacity-50">
              {audit.suggesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Get AI edit suggestions
            </button>
            {audit.suggestionError && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{audit.suggestionError}</div>}
            {audit.suggestion && (
              <div className="space-y-3 bg-slate-950 border border-slate-800 rounded-lg p-4">
                <span className={`text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wider ${audit.suggestion.priority === 'high' ? 'bg-rose-500/20 text-rose-300' : audit.suggestion.priority === 'medium' ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-700 text-slate-300'}`}>{audit.suggestion.priority} priority</span>
                <div><span className="text-[11px] text-slate-400 uppercase tracking-wider">Title suggestion</span><p className="text-sm text-slate-200 mt-1">{audit.suggestion.titleSuggestion || '—'}</p></div>
                <div><span className="text-[11px] text-slate-400 uppercase tracking-wider">Meta description</span><p className="text-sm text-slate-200 mt-1">{audit.suggestion.metaSuggestion || '—'}</p></div>
                <div><span className="text-[11px] text-slate-400 uppercase tracking-wider">H1 suggestion</span><p className="text-sm text-slate-200 mt-1">{audit.suggestion.h1Suggestion || '—'}</p></div>
                <div><span className="text-[11px] text-slate-400 uppercase tracking-wider">Content</span><p className="text-sm text-slate-300 mt-1 whitespace-pre-wrap">{audit.suggestion.contentSuggestion}</p></div>
                <button onClick={() => copyText('seo-suggest', `${audit.suggestion.titleSuggestion || ''}\n\n${audit.suggestion.metaSuggestion || ''}\n\n${audit.suggestion.contentSuggestion || ''}`)} className="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs flex items-center gap-1.5">
                  {copiedId === 'seo-suggest' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copy suggestions
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <PanelLabel>Ranking gaps &amp; position history</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">Each overview refresh stores a daily rank snapshot. Rising, slipping and near-page-1 queries surface here automatically.</p>
          </div>
          <button onClick={() => { loadOverview(true); loadGaps(); }} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5"><RefreshCw className={`w-3.5 h-3.5 ${gaps.status === 'running' ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
        {gaps.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{gaps.error}</div>}
        {gaps.status === 'running' && <div className="flex items-center gap-3 text-sm text-slate-400"><Loader2 className="w-4 h-4 animate-spin text-[var(--pctg-primary)]" /> Crunching position history…</div>}
        {gaps.data?.gaps?.length > 0 && (
          <div className="space-y-1.5">
            {gaps.data.gaps.map((g, i) => (
              <div key={i} className="flex items-center gap-2 text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${g.kind === 'rising' ? 'bg-emerald-500/20 text-emerald-300' : g.kind === 'opportunity' ? 'bg-[var(--pctg-primary)]/20 text-[#8ecbff]' : 'bg-rose-500/20 text-rose-300'}`}>{g.kind}</span>
                <span className="text-slate-300 truncate flex-1" title={g.query}>{g.query}</span>
                <span className="text-slate-500">{g.label}</span>
              </div>
            ))}
          </div>
        )}
        {gaps.data && gaps.data.gaps?.length === 0 && <p className="text-[11px] text-slate-500">No gaps yet — refresh the overview a couple of times over a few days to build history, then check back.</p>}
        {gaps.data?.trends?.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 text-left border-b border-slate-800">
                  <th className="py-2 pr-3 font-medium">Query</th>
                  <th className="py-2 pr-3 font-medium">First</th>
                  <th className="py-2 pr-3 font-medium">Latest</th>
                  <th className="py-2 pr-3 font-medium">Best</th>
                  <th className="py-2 font-medium">Samples</th>
                </tr>
              </thead>
              <tbody>
                {gaps.data.trends.slice(0, 20).map((t, i) => (
                  <tr key={i} className="border-b border-slate-800/50">
                    <td className="py-1.5 pr-3 text-slate-300 truncate max-w-[16rem]" title={t.query}>{t.query}</td>
                    <td className="py-1.5 pr-3 font-mono text-slate-400">{t.firstPosition ?? '—'}</td>
                    <td className="py-1.5 pr-3 font-mono text-slate-200">{t.latestPosition ?? '—'}</td>
                    <td className="py-1.5 pr-3 font-mono text-emerald-300">{t.bestPosition ?? '—'}</td>
                    <td className="py-1.5 text-slate-400">{t.sampled}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <PanelLabel>Weekly digest</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">A one-glance summary of wins, losses and where your traffic comes from.</p>
          </div>
          <button onClick={() => loadDigest(true)} disabled={digest.status === 'running'} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50">
            {digest.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Generate digest
          </button>
        </div>
        {digest.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{digest.error}</div>}
        {digest.data && (
          <div className="space-y-3">
            <p className="text-sm text-slate-200">{digest.data.headline}</p>
            <p className="text-xs text-slate-400">{digest.data.summary}</p>
            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-slate-950 rounded-lg p-3">
                <span className="text-[10px] text-emerald-300 uppercase tracking-wider">Winners</span>
                <ul className="list-disc ml-4 mt-1 space-y-1">{digest.data.winners.map((w, i) => <li key={i} className="text-slate-300">{w.query} <span className="text-slate-500">(+{w.delta})</span></li>)}</ul>
                {digest.data.winners.length === 0 && <p className="text-slate-500 mt-1">None</p>}
              </div>
              <div className="bg-slate-950 rounded-lg p-3">
                <span className="text-[10px] text-rose-300 uppercase tracking-wider">Losers</span>
                <ul className="list-disc ml-4 mt-1 space-y-1">{digest.data.losers.map((l, i) => <li key={i} className="text-slate-300">{l.query} <span className="text-slate-500">({l.delta})</span></li>)}</ul>
                {digest.data.losers.length === 0 && <p className="text-slate-500 mt-1">None</p>}
              </div>
              <div className="bg-slate-950 rounded-lg p-3">
                <span className="text-[10px] text-sky-300 uppercase tracking-wider">Top sources</span>
                <ul className="list-disc ml-4 mt-1 space-y-1">{digest.data.topSources.map((s, i) => <li key={i} className="text-slate-300">{s.source} <span className="text-slate-500">({s.sessions} sessions)</span></li>)}</ul>
            </div>
          </div>
        </div>
      )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <PanelLabel>Competitor SEO</PanelLabel>
            <p className="text-[11px] text-slate-500 mt-1">Sitemap entries and homepage audit results. Sitemap counts show submitted entries, while Google indexing is measured separately.</p>
          </div>
          <button onClick={() => loadComps(true)} disabled={comps.status === 'running'} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${comps.status === 'running' ? 'animate-spin' : ''}`} /> {comps.status === 'running' ? 'Probing…' : 'Run audit'}
          </button>
        </div>
        <div className="flex gap-2">
          <input value={comps.domain} onChange={(e) => setComps((s) => ({ ...s, domain: e.target.value }))} placeholder="Competitor domain, e.g. overclockers.co.uk" className="flex-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <button onClick={addDomain} disabled={!comps.domain.trim()} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md text-xs font-medium disabled:opacity-50">Track competitor</button>
        </div>
        {comps.addMsg && <div className="text-xs text-slate-400">{comps.addMsg}</div>}
        {comps.domains.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {comps.domains.map((d) => (
              <span key={d} className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-full pl-3 pr-1.5 py-1 text-xs text-slate-300">
                {d}
                <button onClick={() => removeDomain(d)} className="text-slate-500 hover:text-rose-400"><Trash2 className="w-3 h-3" /></button>
              </span>
            ))}
          </div>
        )}
        {comps.error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">{comps.error}</div>}
        {comps.list.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 text-left border-b border-slate-800">
                  <th className="py-2 pr-3 font-medium">Domain</th>
                  <th className="py-2 pr-3 font-medium">Sitemap coverage</th>
                  <th className="py-2 pr-3 font-medium">Homepage score</th>
                  <th className="py-2 pr-3 font-medium">Title</th>
                  <th className="py-2 pr-3 font-medium">Words</th>
                  <th className="py-2 pr-3 font-medium">JSON-LD</th>
                  <th className="py-2 font-medium">Issues</th>
                </tr>
              </thead>
              <tbody>
                {comps.list.map(({ domain, homepage, homepageError, sitemap }) => {
                  const count = sitemap?.count;
                  const coverage = typeof count === 'number'
                    ? (count === 0 ? 'No entries detected' : count + (count === 1 ? ' URL' : ' URLs'))
                    : count?.subSitemaps != null
                      ? count.subSitemaps + (count.subSitemaps === 1 ? ' child sitemap' : ' child sitemaps')
                      : 'Unknown';
                  const sparse = homepage && !homepage.title && homepage.wordCount <= 1;
                  const audit = homepageError || sparse ? null : homepage;
                  const score = audit?.score;
                  const crawlStatus = homepageError
                    ? (/^HTTP (401|403)\b/.test(homepageError) ? 'Blocked during audit' : 'Audit unavailable')
                    : sparse ? 'Verify crawl' : null;
                  return (
                    <tr key={domain} className="border-b border-slate-800/50 align-top">
                      <td className="py-2 pr-3 text-[#8ecbff] font-mono">
                        {domain}
                        {crawlStatus && <span className="block text-amber-300" title={homepageError || 'The crawler extracted at most one word and found no page title.'}>{crawlStatus}</span>}
                      </td>
                      <td className="py-2 pr-3 text-slate-200">{coverage}</td>
                      <td className="py-2 pr-3">{score == null ? 'Unknown' : <span className={'font-mono ' + (score >= 70 ? 'text-emerald-300' : score >= 40 ? 'text-amber-300' : 'text-rose-300')}>{score}</span>}</td>
                      <td className="py-2 pr-3 text-slate-300 truncate max-w-[12rem]" title={audit?.title}>{audit ? audit.title || 'Missing' : 'Unknown'}</td>
                      <td className="py-2 pr-3 text-slate-400">{(sparse ? homepage : audit)?.wordCount ?? 'Unknown'}</td>
                      <td className="py-2 pr-3 text-slate-400">{audit?.hasSchema === true ? 'Detected' : audit?.hasSchema === false ? 'Not detected' : 'Unknown'}</td>
                      <td className="py-2 text-slate-500 max-w-[14rem] truncate" title={audit?.issues?.join('; ')}>{audit?.issues?.length ?? 'Unknown'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {comps.status === 'done' && comps.domains.length === 0 && <p className="text-[11px] text-slate-500">Add competitor domains above to compare sitemap coverage and on-page SEO.</p>}
      </div>
    </div>
  );
}