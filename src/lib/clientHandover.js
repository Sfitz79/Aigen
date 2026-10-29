/**
 * Client handover report (R&D finding 70266f4313).
 *
 * A one-click, print-optimised (A4) summary of the current month's lead sweep
 * and social pipeline stats, ready to "Print / Save as PDF" from the browser
 * dialog. No paid PDF dependency: the browser's own print-to-PDF is the renderer.
 *
 * buildHandoverHtml() is pure and side-effect free so it can be pinned by a
 * test without touching storage or the network.
 */

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function monthOf(iso) {
  const v = String(iso || '').trim();
  return v.length >= 7 ? v.slice(0, 7) : '';
}

function inMonth(iso, month) {
  return monthOf(iso) === month;
}

export function summariseMonth({ leads = [], published = [], workforceJobs = [], month }) {
  const m = month || new Date().toISOString().slice(0, 7);
  const monthLeads = (Array.isArray(leads) ? leads : []).filter((l) => inMonth(l?.date, m));
  const monthPosts = (Array.isArray(published) ? published : []).filter((p) => inMonth(p?.date, m));

  const byStatus = monthLeads.reduce((a, l) => {
    const s = String(l?.status || 'new').toLowerCase() || 'new';
    a[s] = (a[s] || 0) + 1;
    return a;
  }, {});

  const byPlatform = monthPosts.reduce((a, p) => {
    const pl = String(p?.platform || 'unknown').toLowerCase() || 'unknown';
    a[pl] = (a[pl] || 0) + 1;
    return a;
  }, {});

  const jobs = (Array.isArray(workforceJobs) ? workforceJobs : []).map((j) => ({
    id: j?.id || null,
    name: j?.name || j?.id || 'Unnamed job',
    status: j?.status || null,
    runs: Array.isArray(j?.history) ? j.history.length : 0,
    errors: Array.isArray(j?.history) ? j.history.filter((h) => String(h?.status || '').toLowerCase() === 'error').length : 0,
  }));

  return {
    month: m,
    generatedAt: new Date().toISOString(),
    leads: {
      total: monthLeads.length,
      byStatus,
      hot: monthLeads.filter((l) => (Number(l?.score) || 0) >= 60).length,
    },
    posts: {
      total: monthPosts.length,
      byPlatform,
    },
    workforce: {
      jobs: jobs.length,
      runs: jobs.reduce((a, j) => a + j.runs, 0),
      errors: jobs.reduce((a, j) => a + j.errors, 0),
    },
  };
}

export function buildHandoverHtml({ leads = [], published = [], workforceJobs = [], month, businessName = 'PCTechGuy Online' }) {
  const summary = summariseMonth({ leads, published, workforceJobs, month });
  const m = summary.month;

  const statusRows = Object.entries(summary.leads.byStatus)
    .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td class="num">${v}</td></tr>`)
    .join('') || '<tr><td colspan="2" class="muted">No leads this month.</td></tr>';

  const platformRows = Object.entries(summary.posts.byPlatform)
    .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td class="num">${v}</td></tr>`)
    .join('') || '<tr><td colspan="2" class="muted">No posts this month.</td></tr>';

  const jobRows = summary.workforce.jobs === 0
    ? '<tr><td colspan="4" class="muted">No workforce jobs recorded.</td></tr>'
    : (workforceJobs || []).map((j) => {
        const runs = Array.isArray(j?.history) ? j.history.length : 0;
        const errors = Array.isArray(j?.history) ? j.history.filter((h) => String(h?.status || '').toLowerCase() === 'error').length : 0;
        return `<tr><td>${escapeHtml(j?.name || j?.id || 'Unnamed')}</td><td class="num">${runs}</td><td class="num">${errors}</td><td>${escapeHtml(j?.status || '-')}</td></tr>`;
      }).join('');

  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8" />
<title>Client handover - ${escapeHtml(m)} - ${escapeHtml(businessName)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", system-ui, -apple-system, sans-serif; color: #111; font-size: 11pt; line-height: 1.45; margin: 0; }
  h1 { font-size: 18pt; margin: 0 0 4px; }
  h2 { font-size: 13pt; margin: 16px 0 6px; border-bottom: 1px solid #ddd; padding-bottom: 2px; }
  .meta { color: #555; font-size: 9pt; margin-bottom: 12px; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 10px 0 14px; }
  .card { border: 1px solid #ddd; border-radius: 6px; padding: 10px 12px; }
  .card .label { font-size: 9pt; color: #666; text-transform: uppercase; letter-spacing: .05em; }
  .card .value { font-size: 20pt; font-weight: 700; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 10pt; }
  th, td { padding: 4px 6px; border-bottom: 1px solid #eee; text-align: left; }
  th { font-size: 9pt; color: #666; text-transform: uppercase; letter-spacing: .05em; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .muted { color: #888; font-style: italic; }
  .no-print { margin: 12px 0; }
  @media print { .no-print { display: none; } body { margin: 0; } }
  footer { margin-top: 18px; font-size: 8pt; color: #888; border-top: 1px solid #eee; padding-top: 6px; }
</style>
</head>
<body>
  <h1>${escapeHtml(businessName)} - monthly handover</h1>
  <div class="meta">Period: ${escapeHtml(m)} &middot; Generated ${escapeHtml(summary.generatedAt.slice(0, 19).replace('T', ' '))} UTC &middot; Source: live studio records</div>

  <div class="grid">
    <div class="card"><div class="label">Leads captured</div><div class="value">${summary.leads.total}</div></div>
    <div class="card"><div class="label">Hot leads</div><div class="value">${summary.leads.hot}</div></div>
    <div class="card"><div class="label">Posts published</div><div class="value">${summary.posts.total}</div></div>
  </div>

  <h2>Leads by status</h2>
  <table><thead><tr><th>Status</th><th class="num">Count</th></tr></thead><tbody>${statusRows}</tbody></table>

  <h2>Posts by platform</h2>
  <table><thead><tr><th>Platform</th><th class="num">Count</th></tr></thead><tbody>${platformRows}</tbody></table>

  <h2>Workforce (agents)</h2>
  <table><thead><tr><th>Job</th><th class="num">Runs</th><th class="num">Errors</th><th>Last status</th></tr></thead><tbody>${jobRows}</tbody></table>
  <p class="muted" style="font-size:9pt;margin-top:4px;">${summary.workforce.jobs} job(s), ${summary.workforce.runs} run(s), ${summary.workforce.errors} error(s) in the recorded history.</p>

  <div class="no-print">
    <button onclick="window.print()" style="padding:8px 14px;border-radius:6px;border:1px solid #ccc;background:#f5f5f5;cursor:pointer;font-size:11pt;">Print / Save as PDF</button>
    <span class="muted" style="margin-left:8px;font-size:9pt;">Use your browser's print dialog and choose "Save as PDF".</span>
  </div>

  <footer>Generated by PCTechGuy Online (aigen studio). Figures are computed from the live lead CSV and workforce job history for the period shown. No personal data beyond lead names and URLs is included.</footer>
</body>
</html>`;
}

export function handoverFilename(month) {
  const m = month || new Date().toISOString().slice(0, 7);
  return `pctg-client-handover-${m}.html`;
}
