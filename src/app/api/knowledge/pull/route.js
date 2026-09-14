import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { pullSite, pullFacebook, pullInstagram, pullTikTok, pullYouTube, pullLocalAds, pullLocalHistory, pullProjects, mergeRaw } from '@/lib/knowledge';

export const dynamic = 'force-dynamic';

const MAX_LOCAL_ENTRIES = 600;

async function run(name, fn) {
  try {
    const r = await fn();
    const data = Array.isArray(r) ? r : (Array.isArray(r?.entries) ? r.entries : []);
    return { source: name, ok: true, error: '', count: data.length, entries: data };
  } catch (e) {
    return { source: name, ok: false, error: String(e?.message || e).slice(0, 300), count: 0, entries: [] };
  }
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const source = String(body.source || 'all').toLowerCase();
  const want = (s) => (source === 'all' ? body[s] !== false : source === s);

  const jobs = [];
  if (want('site')) jobs.push(run('site', () => pullSite()));
  if (want('facebook')) jobs.push(run('facebook', () => pullFacebook(CONFIG.fbPageToken || CONFIG.fbUserToken)));
  if (want('instagram')) jobs.push(run('instagram', () => pullInstagram()));
  if (want('tiktok')) jobs.push(run('tiktok', () => pullTikTok()));
  if (want('youtube')) jobs.push(run('youtube', () => pullYouTube()));
  if (want('ads')) jobs.push(run('ads', () => pullLocalAds()));
  if (want('history')) jobs.push(run('history', () => pullLocalHistory()));
  if (want('projects')) jobs.push(run('projects', () => pullProjects()));

  const results = await Promise.all(jobs);

  const remote = [];
  const local = [];
  for (const r of results) {
    if (!r.ok || !Array.isArray(r.entries)) continue;
    if (['site', 'facebook', 'instagram', 'tiktok', 'youtube'].includes(r.source)) remote.push(...r.entries);
    else local.push(...r.entries);
  }
  const capped = local.slice(0, MAX_LOCAL_ENTRIES);

  let merge = null;
  if (results.some((r) => r.ok)) merge = mergeRaw([...remote, ...capped]);

  return NextResponse.json({
    ok: results.some((r) => r.ok),
    results,
    merged: merge || { total: 0, added: 0 },
    localDir: results.find((r) => r.source === 'ads')?.error ? undefined : CONFIG.marketingDir,
  });
}
