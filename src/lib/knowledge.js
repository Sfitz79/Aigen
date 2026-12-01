import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, getDomains, getPrimaryDomain, dataFile } from './config.js';
import { makeDurable } from './durable.js';
import { brandKitContext, scenarioContext } from './brandKit.js';
import { fetchHtml } from './seo.js';
import { fbPagePosts, postUrl } from './social.js';
import { readPublished } from './publisher.js';
import { readSchedule } from './schedule.js';
import { catalogueKnowledgeContext } from './catalogueKnowledge.js';

const RAW_FILE = path.join(process.cwd(), 'public', 'content', 'past-marketing.json');
const BRIEF_FILE = path.join(process.cwd(), 'public', 'content', 'brand-knowledge.json');
const CAPABILITIES_FILE = path.join(process.cwd(), 'public', 'content', 'capabilities.json');
const PROJECTS_FILE = path.join(process.cwd(), 'public', 'content', 'projects.json');
const CODEBASE_FILE = path.join(process.cwd(), 'public', 'content', 'codebase.json');
const PCPITSTOP_FILE = path.join(process.cwd(), 'public', 'content', 'pcpitstop.json');
const MARKETING_BRAIN_FILE = path.join(process.cwd(), 'public', 'content', 'marketing-brain.json');
const MANUAL_BRAIN_FILE = path.join(process.cwd(), 'public', 'content', 'manual-brain.json');
const BUSINESS_ASSETS_FILE = path.join(process.cwd(), 'public', 'content', 'business-assets.json');

/*
 * THE BRAND BRAIN, ON DURABLE STORAGE.
 *
 * Three of these eight documents are WRITTEN at runtime (the rest are read-only
 * and staying in the bundle is correct). The three written ones - the marketing
 * archive, the brief and the manual brain - all wrote straight into public/,
 * which is READ-ONLY on Vercel. The exact same class of bug already shipped as
 * HTTP 500 `EROFS: ... /var/task/public/content/model-intel.json` from
 * modelIntel.js, so this is a proven production failure and not a theoretical one.
 *
 * WHY THIS IS THE HIGHEST-VALUE TARGET IN THE DEBT LIST. Every generator, the
 * brand-proofing layer, the QC gate and the Genie's own briefing read from these.
 * They are not a cache: they are the input the 100% 5-star reputation claim
 * rests on. If a cold start returns an empty archive, the Genie stops being able
 * to tell what has already been published, and it repeats itself.
 *
 * THE COLD-START TRAP, which is the whole risk of this change and the reason
 * readLocal falls back to the BUNDLED file rather than to dataFile() alone:
 * dataFile() is EMPTY on a Vercel cold start, so a readLocal pointed only there
 * would return [], prime() would seed [], and the first write would PERSIST that
 * emptiness over the Boss's real archive with nothing thrown and no error
 * surfaced. It happened once already with brandKit (41 real assets reduced to 3
 * empty taglines while the QC gate still reported ok).
 *
 * primeKnowledge() must be awaited before any read at a route boundary, and
 * flushKnowledge() after any write. The synchronous read/write signature is
 * deliberately unchanged - there are 51 call sites across 12 files, and making
 * them all async is the highest-risk change available in a working app.
 */
function readJsonDoc(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function writeJsonDoc(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
}

/*
 * The three stores are written out LONGHAND, deliberately.
 *
 * The first version of this was a `makeBrainStore(key, file, seed)` factory. That
 * is tidier and it HID all three stores from audit-server.mjs, which detects a
 * store by matching a literal `key: 'name'` - so the audit reported zero HIGH
 * findings while /api/dashboard and /api/genie/chat went on reading the Brand
 * Brain unprimed. An indirection that makes a store invisible to the check
 * written to catch exactly that is a worse bug than the duplication it removes.
 *
 * Longhand from here on: if a check cannot see it, it cannot protect it.
 */
const RAW_LOCAL = dataFile('knowledge-raw.json');
const BRIEF_LOCAL = dataFile('knowledge-brief.json');
const MANUAL_BRAIN_LOCAL = dataFile('knowledge-brief-manual.json');

const rawStore = makeDurable({
  key: 'knowledge-raw',
  readLocal: () => readJsonDoc(RAW_LOCAL, null) ?? readJsonDoc(RAW_FILE, []),
  writeLocal: (value) => {
    try {
      writeJsonDoc(RAW_LOCAL, value);
    } catch {
      /* surfaced by flushKnowledge() */
    }
  },
  seed: () => [],
});

const briefStore = makeDurable({
  key: 'knowledge-brief',
  readLocal: () => readJsonDoc(BRIEF_LOCAL, null) ?? readJsonDoc(BRIEF_FILE, null),
  writeLocal: (value) => {
    try {
      writeJsonDoc(BRIEF_LOCAL, value);
    } catch {
      /* surfaced by flushKnowledge() */
    }
  },
  seed: () => null,
});

const manualBrainStore = makeDurable({
  key: 'knowledge-brief-manual',
  readLocal: () => readJsonDoc(MANUAL_BRAIN_LOCAL, null) ?? readJsonDoc(MANUAL_BRAIN_FILE, []),
  writeLocal: (value) => {
    try {
      writeJsonDoc(MANUAL_BRAIN_LOCAL, value);
    } catch {
      /* surfaced by flushKnowledge() */
    }
  },
  seed: () => [],
});

/** Load the durable Brand Brain into memory. Await once per request. */
export async function primeKnowledge() {
  await Promise.all([rawStore.prime(), briefStore.prime(), manualBrainStore.prime()]);
  return true;
}

/** Await the queued durable writes. Call after a mutation. */
export async function flushKnowledge() {
  const [raw, brief, manual] = await Promise.all([
    rawStore.flush(), briefStore.flush(), manualBrainStore.flush(),
  ]);
  const failed = [raw, brief, manual].filter((r) => !r.ok);
  if (!failed.length) return { ok: true, backend: raw.backend };
  return { ok: false, backend: 'neon', error: failed[0].error || 'durable write failed' };
}

export const SITE_PAGES = [
  '/',
  '/design-my-own-pc',
  '/services',
  '/what-our-customers-say',
  '/previous-builds',
  '/buying-guide',
  '/about-us',
];

export function readRaw() {
  const d = rawStore.read();
  return Array.isArray(d) ? d : [];
}

export function writeRaw(entries) {
  // Sync local write, durable write queued. Callers must await flushKnowledge()
  // or the archive is lost on the next cold start.
  rawStore.write(Array.isArray(entries) ? entries : []);
}

export function readBrief() {
  const d = briefStore.read();
  return d && typeof d === 'object' ? d : null;
}

export function writeBrief(brief) {
  briefStore.write(brief ?? null);
}

export function readCapabilities() {
  try {
    return JSON.parse(fs.readFileSync(CAPABILITIES_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

export function capabilitiesContext() {
  const c = readCapabilities();
  if (!c) return '';
  const parts = [];
  if (Array.isArray(c.capabilities) && c.capabilities.length) parts.push('You can: ' + c.capabilities.map((x) => `- ${x}`).join('\n'));
  if (Array.isArray(c.models) && c.models.length) parts.push('Models available: ' + c.models.join('; '));
  if (Array.isArray(c.channels) && c.channels.length) parts.push('Channels: ' + c.channels.join(', '));
  if (Array.isArray(c.notes) && c.notes.length) parts.push('Notes: ' + c.notes.join(' '));
  return parts.length ? `\n\n=== GENIE CAPABILITIES (from your knowledgebase) ===\n${parts.join('\n')}` : '';
}

export function readProjects() {
  try {
    return JSON.parse(fs.readFileSync(PROJECTS_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

export function projectsContext() {
  const p = readProjects();
  if (!p || !Array.isArray(p.projects)) return '';
  const mission = p.mission ? `\nFocus: ${p.mission}` : '';
  const lines = p.projects
    .slice()
    .sort((a, b) => (Number(a.priority) || 99) - (Number(b.priority) || 99))
    .map((pr) => {
      let line = `- P${pr.priority || '?'} ${pr.name} (${pr.kind}, ${pr.status || 'unknown'}): ${pr.what || ''}${pr.differentiators?.length ? ' — edge: ' + pr.differentiators.join(', ') : ''}`;
      if (pr.pricing) {
        const priceLine = typeof pr.pricing === 'object'
          ? Object.entries(pr.pricing).filter(([k]) => k !== 'note').map(([k, v]) => `  ${k}: ${v}`).join('\n')
          : `  ${pr.pricing}`;
        line += `\n  PAID-SERVICE PRICING:\n${priceLine}`;
      }
      if (pr.marketingAngle) line += `\n  MARKET: ${pr.marketingAngle}`;
      if (pr.knowledgeSource) line += `\n  CODE: ${pr.knowledgeSource}`;
      return line;
    });
  return `\n\n=== THE BOSS'S PROJECTS / PAID-SERVICE PORTFOLIO (priority order — push effort down this list) ===${mission}\n${lines.join('\n')}`;
}

export function readCodebase() {
  try {
    return JSON.parse(fs.readFileSync(CODEBASE_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

export function codebaseContext() {
  const c = readCodebase();
  if (!c) return '';
  const stack = c.stack ? `Stack: ${Object.entries(c.stack).map(([k, v]) => `${k}=${v}`).join('; ')}` : '';
  const mods = Array.isArray(c.keyModules) ? c.keyModules.join('\n') : '';
  const rules = c.codingRules ? Object.entries(c.codingRules).map(([k, v]) => `- ${k}: ${v}`).join('\n') : '';
  const deps = c.dependencies ? `Runtime deps: ${Object.keys(c.dependencies.runtime || {}).join(', ')}. Dev deps: ${Object.keys(c.dependencies.dev || {}).join(', ')}` : '';
  const config = c.nextConfig ? `next.config.mjs critical: ${Object.entries(c.nextConfig.criticalSettings || {}).map(([k, v]) => `${k}=${v}`).join('; ')}` : '';
  const server = c.customServer ? `Custom server: ${c.customServer.criticalRule || ''}` : '';
  const cache = c.buildCache ? `Build cache: ${c.buildCache.fix || ''}` : '';
  return `\n\n=== APP CODEBASE (so you can reason about coding for this app) ===\n${stack}\n${deps}\n${config}\n${server}\n${cache}\nKey modules:\n${mods}\n\nCODING RULES (MUST FOLLOW — violation breaks the build):\n${rules}`;
}

export function readPcpitstop() {
  try {
    return JSON.parse(fs.readFileSync(PCPITSTOP_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/**
 * Domains we OWN, the brand name, approved taglines and sub-affiliates.
 *
 * Added 2026-10-13 from the owner's own list. This is deliberately a SEPARATE document from
 * seo-domains.json, which holds competitor and retailer domains used for price sourcing -
 * mixing the two would put third-party retailers into "our domains", which is exactly the
 * kind of brand-integrity error the Brand Brain exists to prevent.
 *
 * Taglines are reproduced verbatim. They are approved copy, not a starting point: no agent
 * should invent a variant or re-punctuate one.
 */
export function readBusinessAssets() {
  try {
    return JSON.parse(fs.readFileSync(BUSINESS_ASSETS_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/** Compact block for prompt injection, so the Genie quotes our real domains and taglines. */
export function businessAssetsContext() {
  const a = readBusinessAssets();
  if (!a) return '';

  const domains = (a.ownedDomains || []).map((d) => `- ${d.domain} — ${d.role || 'owned'}`).join('\n');
  const taglines = (a.taglines?.approved || []).map((t) => `- "${t}"`).join('\n');
  const affiliates = (a.subAffiliates || [])
    .map((s) => `- ${s.name} (${(s.domains || []).join(', ')}): ${s.relationship || ''}`)
    .join('\n');

  return `\n\n=== BUSINESS ASSETS (owner-supplied, use verbatim) ===
Brand: ${a.brand?.name || 'PCTECHGUYONLINE'}
Approved taglines (reproduce EXACTLY, never invent a variant):
${taglines}
Domains we OWN:
${domains}
Sub-affiliates (separate entities — never describe as the same business):
${affiliates}`;
}

export function pcpitstopContext() {
  const p = readPcpitstop();
  if (!p) return '';
  const checks = Array.isArray(p.proofingChecks) ? p.proofingChecks.join('; ') : '';
  return `\n\n=== PCPITSTOP (community proofing layer) ===\n${p.role || ''}\nProofing checks: ${checks}`;
}

export function readMarketingBrain() {
  try {
    return JSON.parse(fs.readFileSync(MARKETING_BRAIN_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

export function marketingBrainContext() {
  const b = readMarketingBrain();
  if (!b) return '';
  const parts = [];
  if (b.business) {
    const biz = [];
    if (b.business.structure) biz.push(`Structure: ${b.business.structure}`);
    if (b.business.mission) biz.push(`Mission: ${b.business.mission}`);
    if (b.business.operatingModel) biz.push(`Operating model: ${b.business.operatingModel}`);
    if (b.business.relationshipToPcpitstop) biz.push(`PCPitstop relationship: ${b.business.relationshipToPcpitstop}`);
    if (b.business.roleOfThisApp) biz.push(`This app: ${b.business.roleOfThisApp}`);
    if (biz.length) parts.push('THE BUSINESS YOU SERVE:\n' + biz.join('\n'));
  }
  if (Array.isArray(b.industries) && b.industries.length) {
    parts.push('Industries to master (so your advice stays credible):\n' + b.industries.map((i) => `- ${i.name}: ${i.use}`).join('\n'));
  }
  if (Array.isArray(b.frameworks) && b.frameworks.length) {
    parts.push('Frameworks:\n' + b.frameworks.map((f) => `- ${f.name} — when: ${f.when}. ${f.how}`).join('\n'));
  }
  if (Array.isArray(b.caseStudies) && b.caseStudies.length) {
    parts.push('Case studies:\n' + b.caseStudies.map((c) => `- ${c.name}: ${c.lesson} Apply: ${c.applyTo}`).join('\n'));
  }
  if (Array.isArray(b.tools) && b.tools.length) {
    parts.push('Free/open-source tools to suggest: ' + b.tools.map((t) => `${t.name} (${t.kind}) — ${t.use}`).join('; '));
  }
  if (Array.isArray(b.apis) && b.apis.length) {
    parts.push('APIs already available: ' + b.apis.map((a) => `${a.name} (${a.url}) — ${a.use}`).join('; '));
  }
  if (b.templates) {
    parts.push('Ready-to-use templates:\n' + Object.entries(b.templates).map(([k, v]) => `- ${k}: ${v}`).join('\n'));
  }
  if (Array.isArray(b.fundingPaths) && b.fundingPaths.length) {
    parts.push('Funding paths (in recommended order): ' + b.fundingPaths.map((f) => `${f.name} — ${f.why}`).join(' | '));
  }
  if (b.forecastTemplate) {
    parts.push(`Forecasting: ${b.forecastTemplate.what} Rule: ${b.forecastTemplate.rule}`);
  }
  return parts.length ? `\n\n=== MARKETING BRAIN (frameworks, case studies, tools, templates, funding, forecasting) ===\n${parts.join('\n')}` : '';
}

export function pullProjects() {
  const dirs = String(CONFIG.projectDirs || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  const entries = [];
  const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'out', '.vercel', '.idea', '.vscode', 'coverage', '__pycache__', '.venv', 'venv', '.docyx-cache', '.wrangler', '.turbo', '.cache', 'cache', 'vendor', 'generated', 'dist_electron', 'dist-electron', 'win-unpacked', 'release', 'releases', 'output', 'artifacts']);
  const MAX_ENTRIES = 400;
  const MAX_VISITS = 8000;
  const MAX_TEXT_BYTES = 1 * 1024 * 1024;
  let visits = 0;
  const walk = (dir, root, depth) => {
    if (depth > 5 || entries.length >= MAX_ENTRIES || visits >= MAX_VISITS) return;
    let kids = [];
    try {
      kids = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const k of kids) {
      if (entries.length >= MAX_ENTRIES || visits >= MAX_VISITS) return;
      visits++;
      if (k.isDirectory() && SKIP_DIRS.has(k.name)) continue;
      const full = path.join(dir, k.name);
      if (k.isDirectory()) walk(full, root, depth + 1);
      else if (k.isFile()) {
        const ext = path.extname(k.name).toLowerCase();
        if (!TEXT_EXT.has(ext) && !ext) continue;
        let stat = null;
        try { stat = fs.statSync(full); } catch {}
        if (stat && stat.size > MAX_TEXT_BYTES) continue;
        let text = '';
        try {
          text = fs.readFileSync(full, 'utf8').replace(/\s+/g, ' ').trim().slice(0, 3000);
        } catch {}
        if (text.length >= 20) {
          const rel = path.relative(root, full).replace(/\\/g, '/');
          const project = path.basename(root);
          entries.push({ channel: 'project', source: `${project}/${rel}`, date: '', text });
        }
      }
    }
  };
  for (const d of dirs) {
    if (fs.existsSync(d)) walk(d, d, 0);
  }
  return entries;
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function pullSite() {
  const entries = [];
  for (const p of SITE_PAGES) {
    const url = `https://www.pctechguyonline.com${p}`;
    try {
      const { html } = await fetchHtml(url, 20000);
      const text = stripHtml(html).slice(0, 4000);
      if (text.length > 60) {
        const media = [];
        const ogImg = html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1];
        const ogVideo = html.match(/property="og:video"\s+content="([^"]+)"/i)?.[1];
        const imgs = [...html.matchAll(/<img[^>]+src="([^"]+)"/gi)].map((m) => m[1]).filter((s) => /^https?:/i.test(s)).slice(0, 6);
        for (const s of [ogImg, ...imgs]) if (s) media.push({ type: 'image', url: s });
        if (ogVideo) media.push({ type: 'video', url: ogVideo });
        entries.push({ channel: 'website', source: url, date: '', text, media });
      }
    } catch {}
  }
  return entries;
}

export async function pullFacebook(fbToken) {
  if (!CONFIG.fbPageId || !fbToken) return [];
  const posts = await fbPagePosts(CONFIG.fbPageId, fbToken, 25);
  return posts.map((p) => {
    const media = [];
    if (p?.full_picture) media.push({ type: 'image', url: p.full_picture });
    for (const att of p?.attachments?.data || []) {
      const m = att?.media;
      if (m?.image?.src) media.push({ type: 'image', url: m.image.src });
      if (m?.source) media.push({ type: 'video', url: m.source });
      for (const sub of att?.subattachments?.data || []) {
        if (sub?.media?.image?.src) media.push({ type: 'image', url: sub.media.image.src });
        if (sub?.media?.source) media.push({ type: 'video', url: sub.media.source });
      }
    }
    return {
      channel: 'facebook',
      source: postUrl(CONFIG.fbPageId, p),
      date: p.created_time || '',
      text: (p.message || '').slice(0, 2000),
      media,
    };
  });
}

export async function pullInstagram() {
  if (!CONFIG.instagramAccountId || !CONFIG.instagramToken) return [];
  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${CONFIG.instagramAccountId}/media?fields=caption,permalink,timestamp,media_url,media_type,thumbnail_url&limit=25&access_token=${CONFIG.instagramToken}`, {
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.data)) return [];
    return data.data.map((p) => {
      const media = [];
      const kind = String(p.media_type || '').toUpperCase();
      if (kind === 'VIDEO' && (p.media_url || p.thumbnail_url)) {
        if (p.thumbnail_url) media.push({ type: 'image', url: p.thumbnail_url });
        if (p.media_url) media.push({ type: 'video', url: p.media_url });
      } else if (p.media_url) {
        media.push({ type: /VIDEO/i.test(kind) ? 'video' : 'image', url: p.media_url });
      }
      return {
        channel: 'instagram',
        source: p.permalink || '',
        date: p.timestamp || '',
        text: (p.caption || '').slice(0, 2000),
        media,
      };
    });
  } catch {
    return [];
  }
}

const TIKTOK_LIST_API = 'https://open.tiktokapis.com/v2/post/publish/video/list/';

export async function pullTikTok(limit = 25) {
  try {
    const { getSocialToken } = await import('./socialAuth');
    const { token } = await getSocialToken('tiktok');
    if (!token) return [];
    const res = await fetch(TIKTOK_LIST_API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({ max_count: Math.min(limit, 50) }),
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    const videos = data?.data?.videos || [];
    if (!res.ok || !Array.isArray(videos)) return [];
    return videos.map((v) => {
      const text = [v.title, v.video_description, v.caption].filter(Boolean).join(' ').trim().slice(0, 2000);
      const media = [];
      if (v.cover_image_url) media.push({ type: 'image', url: v.cover_image_url });
      const vid = v.id || v.video_id || '';
      const videoUrl = v.play_url || v.download_url || (vid ? `https://www.tiktok.com/@simonfitzner/video/${vid}` : '');
      if (videoUrl) media.push({ type: 'video', url: videoUrl });
      return {
        channel: 'tiktok',
        source: v.share_url || `https://www.tiktok.com/@simonfitzner/video/${vid}`,
        date: v.create_time ? new Date(v.create_time * 1000).toISOString() : '',
        text,
        media,
      };
    });
  } catch {
    return [];
  }
}

async function youtubeJson(path) {
  const { fetchWithRetry } = await import('./utils');
  const base = 'https://www.googleapis.com/youtube/v3';
  const url = `${base}${path}`;
  const res = await fetchWithRetry(url, { signal: AbortSignal.timeout(30000) }, { retries: 2, delayMs: 800 });
  return res.json().catch(() => ({}));
}

export async function pullYouTube(limit = 25) {
  const apiKey = CONFIG.youtubeApiKey;
  const channelId = CONFIG.youtubeChannelId;
  if (!apiKey || !channelId) return [];
  try {
    const chan = await youtubeJson(`/channels?part=contentDetails&id=${encodeURIComponent(channelId)}&key=${encodeURIComponent(apiKey)}`);
    const uploads = chan?.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploads) return [];
    const entries = [];
    let pageToken = '';
    while (entries.length < limit && pageToken !== null) {
      const q = new URLSearchParams({ part: 'snippet', playlistId: uploads, maxResults: '50', key: apiKey });
      if (pageToken) q.set('pageToken', pageToken);
      const list = await youtubeJson(`/playlistItems?${q.toString()}`);
      for (const it of list?.items || []) {
        const s = it?.snippet;
        if (!s) continue;
        const media = [];
        const thumbs = s.thumbnails || {};
        const bestThumb = (thumbs.maxres || thumbs.high || thumbs.medium || thumbs.default)?.url;
        if (bestThumb) media.push({ type: 'image', url: bestThumb });
        const vid = it?.contentDetails?.videoId || s.resourceId?.videoId || '';
        if (vid) media.push({ type: 'video', url: `https://www.youtube.com/watch?v=${vid}` });
        entries.push({
          channel: 'youtube',
          source: `https://www.youtube.com/watch?v=${vid}`,
          date: s.publishedAt || '',
          text: `${s.title || ''}\n\n${s.description || ''}`.trim().slice(0, 2000),
          media,
        });
        if (entries.length >= limit) break;
      }
      pageToken = list?.nextPageToken || null;
    }
    return entries;
  } catch {
    return [];
  }
}

export function mergeRaw(entries) {
  const existing = readRaw();
  const seen = new Set(existing.map((e) => `${e.channel}|${e.source}|${e.text.slice(0, 120)}`));
  let added = 0;
  for (const e of entries) {
    const k = `${e.channel}|${e.source}|${e.text.slice(0, 120)}`;
    if (!seen.has(k)) {
      seen.add(k);
      existing.push({ ...e, pulledAt: new Date().toISOString() });
      added++;
    }
  }
  writeRaw(existing);
  return { total: existing.length, added };
}

const SKIP_DIRS = ['advert material', 'wallpapers and backgrounds', 'pictures of pcs and accessories', 'publicity'];
const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.html', '.htm', '.csv', '.xml', '.log', '.pub']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.wmv']);

const PUB_NOISE = new Set([
  'quill96 story group class', 'microsoft publisher 3.0', 'mspublisher.3', 'master page a', 'master page b',
  'summaryinformation', 'documentsummaryinformation', 'web site form response', 'your information was received',
  'formdata.htm', 'http://example.com/~user/ispscript.cgi', 'someone@example.com', 'sample 1', 'a3 landscape',
  'browalliaupc', 'malgun gothic', 'microsoft himalaya', 'estrange edessa', 'estrangela', 'mv boli',
  'iskoola pota', 'plantagenet cherokee', 'euphemia regular cas', 'mongolian baiti', 'times new roman',
  'dokchampa', 'cartoondembold', 'canon mg3100 series printer ws', 'root entry', 'escherdelaystm', 'escherstm',
  'quillsub', 'envelope', 'internal', 'contents',
]);

function extractPubText(bytes) {
  const text = Buffer.from(bytes).toString('utf16le');
  const lines = [];
  const seen = new Set();
  for (const m of text.matchAll(/[ -~\t]{6,}/g)) {
    const raw = m[0].replace(/\t/g, ' ').trim();
    if (raw.length < 6) continue;
    if (/\.(png|jpe?g|webp|gif|svg|pub|tmp)$/i.test(raw)) continue;
    if (/^[a-z0-9_-]+\s*\(/i.test(raw) && !/\s\w/.test(raw)) continue;
    if (/[\u0000-\u001f]/u.test(raw)) continue;
    const words = raw.split(' ').filter(Boolean);
    if (words.length < 2 && raw.length < 12) continue;
    if (!/[a-zA-Z]/.test(raw)) continue;
    if (/^[A-Za-z0-9_-]{6,}$/.test(raw) && /[_-]/.test(raw)) continue;
    if (/^[A-Z][a-zA-Z]{2,}$/.test(raw)) continue;
    if (/[a-z][A-Z][a-z]/.test(raw) && words.length === 1) continue;
    if (PUB_NOISE.has(raw.toLowerCase())) continue;
    const key = raw.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(raw);
    if (lines.length >= 60) break;
  }
  return lines.join('\n');
}

function cleanFileName(name) {
  return path.basename(name, path.extname(name)).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

let adsCache = null;
let adsCacheAt = 0;

export function pullLocalAds() {
  const root = CONFIG.marketingDir;
  if (!root || !fs.existsSync(root)) return { dir: root, entries: [] };
  if (adsCache && Date.now() - adsCacheAt < 60000) return { dir: root, entries: adsCache };
  const entries = [];
  const MAX_ENTRIES = 600;
  const MAX_TEXT_BYTES = 2 * 1024 * 1024;
  const walk = (dir, depth) => {
    if (depth > 6 || entries.length >= MAX_ENTRIES) return;
    let kids = [];
    try { kids = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const k of kids) {
      const full = path.join(dir, k.name);
      if (k.isDirectory()) {
        if (SKIP_DIRS.includes(k.name.toLowerCase())) continue;
        walk(full, depth + 1);
      } else if (k.isFile()) {
        const ext = path.extname(k.name).toLowerCase();
        const rel = path.relative(root, full).replace(/\\/g, '/');
        let stat = null;
        try { stat = fs.statSync(full); } catch {}
        const date = stat ? new Date(stat.mtimeMs).toISOString() : '';
        if (TEXT_EXT.has(ext)) {
          let text = '';
          if (stat && stat.size > MAX_TEXT_BYTES) {
            text = `[large ${ext} file skipped by size (${(stat.size / 1048576).toFixed(1)} MB) — ${rel}]`;
          } else {
            try {
              if (ext === '.pub') text = extractPubText(fs.readFileSync(full));
              else {
                text = fs.readFileSync(full, 'utf8');
                if (ext === '.html' || ext === '.htm') text = stripHtml(text);
              }
            } catch {}
          }
          text = (text || '').replace(/\s+/g, ' ').trim().slice(0, 3000);
          if (text.length >= 20) entries.push({ channel: 'ad', source: rel, date, text });
        } else if (VIDEO_EXT.has(ext)) {
          const label = cleanFileName(k.name);
          if (label.length >= 3) entries.push({ channel: 'video', source: rel, date, text: label });
        }
      }
    }
  };
  walk(root, 0);
  const manifest = path.join(root, '_video-manifest.txt');
  if (fs.existsSync(manifest) && entries.length < MAX_ENTRIES) {
    try {
      const lines = fs.readFileSync(manifest, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      for (const rel of lines) {
        if (entries.length >= MAX_ENTRIES) break;
        const label = cleanFileName(rel);
        if (label.length >= 3) entries.push({ channel: 'video', source: rel, date: '', text: label });
      }
    } catch {}
  }
  adsCache = entries;
  adsCacheAt = Date.now();
  return { dir: root, entries };
}

export function pullLocalHistory() {
  const entries = [];
  try {
    const hist = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'adverts', 'history.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(hist)) {
      for (const h of hist) {
        const parts = [h.script, h.inputs?.prompt, h.inputs?.script, h.videoPrompt].filter(Boolean).map((s) => String(s).trim()).filter((s) => s.length > 5);
        if (parts.length) entries.push({ channel: 'advert', source: h.result?.url || `advert ${h.id}`, date: h.createdAt || '', text: parts.join('\n').slice(0, 2000) });
      }
    }
  } catch {}
  for (const p of readPublished()) {
    if (p.message && p.message.trim().length > 5) entries.push({ channel: 'social', source: `published/${p.platform}/${p.id}`, date: p.date || '', text: p.message });
  }
  for (const s of readSchedule()) {
    if (s.status === 'published' && s.message && s.message.trim().length > 5) entries.push({ channel: 'social', source: `scheduled/${s.id}`, date: s.publishedAt || s.scheduledFor || '', text: s.message });
  }
  return entries;
}

export function brandContext() {
  const b = readBrief();
  const domains = getDomains();
  const primary = getPrimaryDomain();
    const manual = manualBrainContext();
    const kit = brandKitContext();
    const scenarios = scenarioContext();
    // Owner-supplied owned domains, brand name, verbatim taglines and sub-affiliates.
    // Without this the generators had no authoritative list of OUR domains, which is how
    // third-party retailers end up quoted as if they were ours.
    const assets = businessAssetsContext();
  const liveFacts =
    b && Array.isArray(b.liveFactsOverride?.facts) && b.liveFactsOverride.facts.length
      ? `\n\n=== LIVE-FACTS OVERRIDE (AUTHORITATIVE — Boss-corrected, verified ${b.liveFactsOverride.updatedAt || 'recently'}) ===\nWhere these conflict with training data, earlier turns or other context, THESE WIN. Quote accurately; never re-assert the opposite; never recycle the Boss's credentials as the Genie's own work.\n${b.liveFactsOverride.facts
          .map((f, i) => `${i + 1}. ${f}`)
          .join('\n')}\n${(Array.isArray(b.liveFactsOverride.alwaysReflect) ? b.liveFactsOverride.alwaysReflect : []).map((r, i) => `${i + 1}. ${r}`).join('\n')}\n`
      : '';
    if (!b || !b.voice) return `${manual || ''}${kit}${scenarios}${assets}${liveFacts}${catalogueKnowledgeContext()}`;
  return `\n\n=== BRAND VOICE — learned from your past marketing (website, Facebook, Instagram, advert studio runs, published posts, and your local ad files) ===
OWNER PRODUCT-CLAIM RULE: Hand-built in the UK and the PCTG 2-year warranty apply ONLY to PCs built by PCTG. Never apply these claims to manufacturer-built laptops, third-party systems, components, peripherals, accessories or software. For other products, quote only their individually verified manufacturer/seller warranty terms. If build provenance or warranty is unknown, omit the claim; do not infer it from the shop or brand. This rule overrides generic brand examples and previous marketing samples.
Brand: ${primary} (UK custom gaming PC builder)
All domains: ${domains.join(', ')}
Software products in the brand: PCTG System Optimizer Pro (paid consumer PC optimizer — £30 Standard / £50 PRO + add-ons) and CrimsonCore OS (paid all-in-one business suite for SMBs/IT providers).
Focus: ${b.focus || 'Priority 1 = selling PCs, Priority 2 = PC Optimizer app, Priority 3 = software app store.'}
Voice: ${b.voice}
Audience: ${b.audience}
Tones: ${(b.tones || []).join('; ')}
Content pillars: ${(b.pillars || []).join('; ')}
Post formats that recur: ${(b.formats || []).join('; ')}
CTA style: ${b.cta}
Do: ${(b.doList || []).join('; ')}
Avoid: ${(b.dontList || []).join('; ')}
  Match this voice unless the request clearly needs another.${manual}${kit}${scenarios}${assets}${liveFacts}${catalogueKnowledgeContext()}`;
}

// ── Manual Brain ──────────────────────────────────────────────────────────────

export function readManualBrain() {
  const d = manualBrainStore.read();
  return Array.isArray(d) ? d : [];
}

export function writeManualBrain(entries) {
  manualBrainStore.write(Array.isArray(entries) ? entries : []);
}

export function addManualEntry(entry) {
  const entries = readManualBrain();
  const id = 'mb-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  const item = { id, addedAt: new Date().toISOString(), ...entry };
  entries.push(item);
  writeManualBrain(entries);
  return item;
}

export function removeManualEntry(id) {
  const entries = readManualBrain();
  const filtered = entries.filter((e) => e.id !== id);
  if (filtered.length === entries.length) return false;
  writeManualBrain(filtered);
  return true;
}

export function manualBrainContext() {
  const entries = readManualBrain();
  if (!entries.length) return '';
  const parts = entries.map((e) => {
    const label = e.title || e.name || e.url || e.id;
    const type = e.type || 'note';
    if (type === 'url') return `- [URL: ${label}] ${e.content || e.url || ''}`;
    if (type === 'image') return `- [Image: ${label}] ${e.description || e.content || 'brand image provided'}`;
    if (type === 'video') return `- [Video: ${label}] ${e.description || e.content || 'brand video provided'}`;
    if (type === 'folder') return `- [Folder: ${label}] ${e.content || 'folder contents added to knowledge'}`;
    return `- [${type}: ${label}] ${(e.content || '').slice(0, 500)}`;
  });
  return `\n\n=== MANUAL BRAND KNOWLEDGE (added by you) ===\n${parts.join('\n')}`;
}

// ── Schedule & R&D Scout Knowledge ──────────────────────────────────────────

export function schedulePipelineContext() {
  try {
    const list = readSchedule();
    if (!Array.isArray(list) || !list.length) return '';
    const pending = list.filter((s) => s.status === 'pending');
    const published = list.filter((s) => s.status === 'published');
    const summary = [`Pending posts: ${pending.length}, Published posts: ${published.length}`];
    if (pending.length > 0) {
      summary.push('Upcoming scheduled content:');
      for (const p of pending.slice(0, 5)) {
        summary.push(`- [${(p.platforms || ['social']).join(', ')}] ${p.scheduledFor || 'Upcoming'}: "${(p.message || '').slice(0, 80)}"`);
      }
    }
    return `\n\n=== SOCIAL & CAMPAIGN PIPELINE (Live Queue) ===\n${summary.join('\n')}`;
  } catch {
    return '';
  }
}

export function competitorMatrixContext() {
  return `\n\n=== UK COMPETITOR BENCHMARK & DIFFERENTIATION MATRIX ===
1. Scan.co.uk (3XS Systems):
   - Position: Premium brand, strong components distributor, higher build fees (£75–£150 built-in), 3-year warranty.
   - Our Edge: Lower price-to-performance overhead, zero bloatware, personal direct builder support, transparent component costs.
2. Overclockers UK (OcUK):
   - Position: High-end enthusiast, custom water-cooling, heavy brand prestige, premium pricing tiers.
   - Our Edge: We match enthusiast build quality (hand-tested, tuned XMP/EXPO, cable-managed) without the massive brand markup.
3. CyberPowerPC UK & PC Specialist:
   - Position: High-volume assembly, long configurator menus, often slower standard dispatch (7–14 days) or entry-tier PSUs/motherboards.
   - Our Edge: Hand-picked tier-1 power supplies and motherboards, rigorous thermal stress testing, included 2-year warranty, free build & setup.
Core Differentiators for pctechguyonline.com:
- Maximum FPS per Pound Sterling (£).
- 2-Year Comprehensive Warranty & Free Assembly + Thermal Stress Testing.
- 100% 5-Star Customer Satisfaction Record & Direct UK Support.`;
}

export function marketingPlaybookContext() {
  return `\n\n=== MARKETING OPERATIONAL PLAYBOOK & FORMULAS ===
TARGET AUDIENCE PERSONAS:
1. Budget Esports Gamers (£650–£950):
   - Games: CS2, Valorant, Fortnite, Rocket League, Apex Legends, Warzone.
   - Key Hook: 200+ FPS guaranteed for under £1k, zero bloat, tuned RAM, instant plug-and-play.
2. 1440p Sweet-Spot Enthusiasts (£1,100–£1,650):
   - Games: Cyberpunk 2077, Space Marine 2, Black Myth: Wukong, GTA 6 ready.
   - Key Hook: Ultra settings, high VRAM, DLSS/FSR ray-tracing smoothness, whisper-quiet thermals.
3. 4K Enthusiasts & Content Creators (£1,850–£3,500+):
   - Games/Workloads: 4K Ultra, Flight Simulator, iRacing, Premiere Pro, Blender, Unreal Engine 5.
   - Key Hook: Elite tier-1 silicon, custom aesthetics, maximum airflow, 2-year peace of mind.
4. PCTG System Optimizer Software Add-on (£19.99 standalone or FREE with all custom PC builds):
   - Key Hook: Instant latency reduction, background bloatware purging, one-click Windows optimization.

HIGH-CONVERTING COPYWRITING FRAMEWORKS:
- Short-Form Video (TikTok / Reels / Shorts):
  1. 0–2s Disruption Hook (Visual or audio pattern interrupt, e.g. "Stop buying pre-builts with cheap power supplies...").
  2. 3–15s Benchmark & Visual Proof (Show real FPS numbers, thermal stress test, clean cable run).
  3. 16–25s Offer & Low-Friction CTA ("Custom built, tested, and shipped in the UK with a 2-year warranty — link in bio").
- Social & Paid Ads (AIDA / Problem-Agitate-Solve):
  - Problem (Overpriced slow pre-builts) -> Agitate (Overheating, bloatware, dropped frames) -> Solve (Hand-built pctechguyonline rig) -> Call to Action.
- SEO & AEO (AI Answer Engine Optimization):
  - Direct 2-sentence conversational answer -> Structured specifications table -> Real UK £ pricing -> FAQ schema.`;
}
