/**
 * Pure helpers for the Social Pipeline CSV/Excel export (R&D finding 5db29cbee0).
 *
 * WHY THIS EXISTS. The social pipeline publishes to Facebook/Instagram/X/Threads/
 * LinkedIn/Reddit/TikTok and records every successful publish in the published
 * store (src/lib/publishedStore.js). Until now there was no way to get that
 * history out as a table - the Boss could only read it inside the studio. This
 * turns the publish log into a CSV (opens in Excel) so it can be analysed,
 * shared or archived.
 *
 * The builder is pure and side-effect free so it can be pinned by a test without
 * touching the filesystem or the auth layer.
 */

export const SOCIAL_EXPORT_HEADERS = [
  'Date', 'Platform', 'Post ID', 'Message', 'Image URL', 'Video URL', 'Post URL',
  'Overridden', 'Override Reason', 'Gate Score', 'Gate Summary', 'Issues',
  'Insights', 'Insights Error',
];

export function csvCell(value) {
  if (Array.isArray(value)) value = value.join(' | ');
  if (value && typeof value === 'object') value = JSON.stringify(value);
  let text = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function normalisePost(p) {
  const post = p && typeof p === 'object' ? p : {};
  return [
    post.date || '',
    post.platform || '',
    post.id || '',
    post.message || '',
    post.imageUrl || '',
    post.videoUrl || '',
    post.url || '',
    post.overridden ? 'yes' : 'no',
    post.overrideReason || '',
    post.gateScore ?? '',
    post.gateSummary || '',
    Array.isArray(post.issues) ? post.issues : [],
    post.insights ? JSON.stringify(post.insights) : '',
    post.insightsError || '',
  ];
}

export function buildSocialPipelineCsv(posts) {
  const rows = Array.isArray(posts) ? posts.map(normalisePost) : [];
  return [SOCIAL_EXPORT_HEADERS, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function socialExportFilename() {
  return 'pctg-social-pipeline-export.csv';
}
