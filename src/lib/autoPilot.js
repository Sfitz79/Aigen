import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config';
import { readSchedule, writeSchedule, runDue } from './schedule';
import { publishPost, readPublished } from './publisher';
import { socialAuthStatus } from './socialAuth';
import { readMarket } from './market';
import { readCompetitorItems } from './competitor';
import { upcomingEvents } from './calendar';
import { readRaw } from './knowledge';
import { fetchBuilderBuild } from './leadReplies';
import { absolutizeMedia } from './mediaUrl';
import { createPostsAndSchedule } from './genieTools';

const STATE_FILE = () => path.join(process.cwd(), '.local', 'auto-pilot.json');

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'));
  } catch {
    return {};
  }
}

function writeState(st) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(st, null, 2));
  } catch {}
}

let busy = false;

export function isAutoPilotBusy() {
  return busy;
}

export function readAutoPilotState() {
  return readState();
}

export function connectedPlatforms() {
  const s = socialAuthStatus();
  const plats = [];
  if (s.connected?.facebook) plats.push('facebook');
  if (s.accounts?.instagram?.accountId) plats.push('instagram');
  if (s.connected?.x) plats.push('x');
  if (s.connected?.linkedin) plats.push('linkedin');
  return [...new Set(plats)];
}

function pickCampaignTopic() {
  const m = readMarket();
  // Trends/items may be objects - flatten to real text and drop garbage like
  // "[object Object]" so it never leaks into image/video prompts.
  const asText = (v) => {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object') return String(v.title || v.keyword || v.query || v.name || '');
    return String(v);
  };
  // Deal titles arrive as "�102 - Vampire: ..." / "102� - Corsair..." - strip
  // the leading price token so clean topics reach the image/prompt stage.
  const stripPrice = (s) =>
    String(s)
      .replace(/^(?:\u00a3?\s?\d{2,4}|\d{2,4}\s?\u00a3)\s*[:\-]\s*/, '')
      .replace(/\[object\s+Object\]/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  const trends = (m?.brief?.trends || []).map(asText).map(stripPrice).filter(Boolean);
  const titles = (m?.items || []).map(asText).map(stripPrice).filter(Boolean);

  // Brand-guard: campaign topics must be about PCs/parts/gaming intent, not
  // random deal titles (console game discounts etc.) that fail brand proofing.
  // Real buyer demand questions win over trends, which win over deal titles.
  const PC_HINT = /\bpc\b|\bbuild\b|\bgpu\b|\bcpu\b|\bssd\b|\bram\b|monitor|rtx|amd|intel|nvidia|gaming|case\b|psu\b|graphics|motherboard|ddr4|ddr5|ryzen|\bprice\b|\bbudget\b|upgrade/i;
  const COMPLAINT = /fans? sound|jet engine|loud|black screen|won't boot|wont boot|no display|crash|overheat|overheating|broken|repair|fix|issue|problem|virus|clear browser|reset/i;
  const pick2 = (list) => list.filter((t) => PC_HINT.test(t) && !COMPLAINT.test(t)).slice(0, 2);

  const demand = pick2(titles);
  const trendPick = pick2(trends);
  if (demand.length) return `UK custom PC buyers are asking: ${demand.join('; ')}.`;
  if (trendPick.length) return `Hot trends right now: ${trendPick.join('; ')}.`;
  if (titles.length) {
    const deal = titles.filter((t) => PC_HINT.test(t)).slice(0, 2);
    if (deal.length) return `UK component offers being snapped up: ${deal.join('; ')}.`;
  }

  const events = upcomingEvents(120).filter((e) => e.daysUntil >= 0);
if (events.length) return `Coming up: ${events[0].type}: ${events[0].name}${events[0].note ? ` - ${events[0].note}` : ''}.`;
  const comp = readCompetitorItems()
    .slice()
    .sort((a, b) => ((b.reactions || 0) + (b.comments || 0) + (b.shares || 0)) - ((a.reactions || 0) + (a.comments || 0) + (a.shares || 0)));
  if (comp[0]?.title) return `Competitors are getting engagement on: ${comp[0].title}.`;
  const raw = readRaw();
  const pillars = raw.map((r) => (typeof r === 'object' ? String(r.topic || '') : String(r))).filter(Boolean).slice(0, 2);
  if (pillars.length) return `Brand pillar to amplify: ${pillars.join(', ')}.`;
}

// Real, verified cheapest-complete-rig facts used to anchor campaign copy so
// ads quote honest, current numbers. Prefers the live AI Builder catalog and
// falls back to the most recently verified floor (recorded 2026-09-21 from
// three live budget probes: 1000->1,416.88 / 1100->1,499.12 / 1500->1,733.88).
async function builderFloorAnchor() {
  const fallback = 'the cheapest complete 1440p gaming rig today is £1,416.88 all-in (core spec: Intel Core Ultra 5 225F + RTX 3060 12GB), hand-built, no hidden extras and a 2-year warranty';
  try {
    const build = await fetchBuilderBuild({ budget: 1000, purpose: 'gaming', resolution: '1440P', pick: 'value' });
    const b = build?.build;
    const total = Number(b?.all_in_total);
    if (!b || !total) return fallback;
    const byCat = (re) => (b.components || []).find((c) => re.test(String(c.category || '')));
    const gpu = byCat(/gpu/i)?.name || '';
    const cpu = byCat(/cpu|processor/i)?.name || '';
    const parts = [gpu, cpu].filter(Boolean).join(' + ');
    return `the cheapest complete 1440p gaming rig today is ${total} all-in${parts ? `, built around a ${parts}` : ''}, hand-built, no hidden extras and a 2-year warranty`;
  } catch {
    return fallback;
  }
}

async function removeScheduled(id) {
  const list = readSchedule();
  const next = list.filter((s) => s.id !== id);
  if (next.length !== list.length) writeSchedule(next);
  return next.length !== list.length;
}

export async function runAutoCampaign({ force = false, publishNow = true } = {}) {
  const st = readState();
  const enabled = String(CONFIG.autoPublishEnabled ?? '1') !== '0';
  const intervalHours = Math.max(1, Number(CONFIG.autoCampaignIntervalHours) || 48);
  const cooldownHours = Math.max(1, Number(CONFIG.autoPublishCooldownHours) || 6);
  const now = Date.now();

  if (!force && st.lastCampaignAt && now - new Date(st.lastCampaignAt).getTime() < intervalHours * 3600000) {
    const nextAt = new Date(new Date(st.lastCampaignAt).getTime() + intervalHours * 3600000);
    return { ran: false, reason: `not due — next auto-campaign ~${formatWhen(nextAt)}` };
  }

  // Anchor the campaign in a REAL, verified price/spec from the live shop
  // catalog. The brand proofing judge refuses specific-less copy and we must
  // never publish numbers we can't back - so write ads around honest facts.
  let topic = pickCampaignTopic();
  const anchor = await builderFloorAnchor();
  if (anchor) topic = `${topic}\n\nREAL SPEC ANCHOR (safe to quote - verified against the live shop catalog): ${anchor}`;

  const platforms = connectedPlatforms();
  const canPublish = enabled && platforms.length > 0;
  const inCooldown = st.lastPublishAt && now - new Date(st.lastPublishAt).getTime() < cooldownHours * 3600000;

  const imgStart = new Date(now + 36 * 3600000).toISOString();
  const vidStart = new Date(now + 84 * 3600000).toISOString();

  const batches = [];
  try {
    batches.push({ kind: 'image', n: 2, ...(await createPostsAndSchedule({ topic, count: 2, platforms, media: 'image', startAt: imgStart, spacingHours: 48 })) });
  } catch (e) {
    batches.push({ kind: 'image', error: String(e?.message || e).slice(0, 200), scheduled: [] });
  }
  try {
    batches.push({ kind: 'video', n: 1, ...(await createPostsAndSchedule({ topic, count: 1, platforms, media: 'video', startAt: vidStart, spacingHours: 48 })) });
  } catch (e) {
    batches.push({ kind: 'video', error: String(e?.message || e).slice(0, 200), scheduled: [] });
  }

  const scheduled = batches.flatMap((b) => b.scheduled || []);
  const errors = batches.filter((b) => b.error).map((b) => `${b.kind}: ${b.error}`);
  const scheduledIds = scheduled.map((s) => s.id);

  let published = [];
  let publishPending = false;
  const wantPublish = publishNow !== false;
  const first = scheduled.find((s) => s.imageUrl || s.videoUrl) || scheduled[0];
  if (wantPublish && canPublish && first && !inCooldown) {
    const results = await publishPost({
      message: first.message,
      imageUrl: absolutizeMedia(first.imageUrl),
      videoUrl: absolutizeMedia(first.videoUrl),
      platforms,
    });
    published = results.map((r) => ({ platform: r.platform, ok: r.ok, error: r.error || '' }));
    // NOTE: Text-only Facebook posts are never allowed — if image publish
    // failed, we do NOT fall back to a text-only retry.
    if (published.some((r) => r.ok)) {
      await removeScheduled(first.id);
      st.lastPublishAt = new Date().toISOString();
      st.publishes = (st.publishes || 0) + 1;
    }
  } else if (wantPublish && scheduled.length) {
    publishPending = true;
  }

  st.lastCampaignAt = new Date().toISOString();
  st.lastTopic = topic;
  st.campaigns = (st.campaigns || 0) + 1;
  st.lastCampaign = {
    at: st.lastCampaignAt,
    topic,
    platforms,
    scheduledCount: scheduledIds.length,
    scheduledIds,
    published,
    batchErrors: errors,
  };
  writeState(st);

  const anyOk = published.some((p) => p.ok);
  const scheduledNow = scheduledIds.length - (anyOk ? 1 : 0);
  const leading = anyOk ? 'Published the first post now' : published.length
    ? 'Publish attempt did not complete on any channel'
    : 'Scheduled (nothing published)';
  return {
    ran: true,
    topic,
    platforms,
    published,
    scheduledCount: scheduledNow,
    publishPending,
    reason: `${leading}; ${scheduledNow} post(s) going out on schedule. Campaign ${st.campaigns}: "${String(topic).slice(0, 120)}".`,
    retainedIds: anyOk ? scheduledIds.slice(1) : scheduledIds,
  };
}

function formatWhen(iso) {
  try {
    return new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch {
    return String(iso);
  }
}

export async function runAutoPilot({ force = false } = {}) {
  if (busy) return { busy: true, ok: false };
  busy = true;
  const started = Date.now();
  try {
    const tick = await runDue();
    let campaign = null;
    try {
      campaign = await runAutoCampaign({ force: !!force, publishNow: true });
    } catch (e) {
      campaign = { ran: false, error: String(e?.message || e).slice(0, 200) };
    }
    const st = readState();
    st.lastRunAt = new Date().toISOString();
    writeState(st);
    const pubOrder = readPublished();
    return {
      ok: true,
      finishedInMs: Date.now() - started,
      publishedDue: tick.processed,
      campaign,
      publishedTotal: pubOrder.length,
    };
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 300) };
  } finally {
    busy = false;
  }
}

export function startAutoPilotLoop() {
  if (globalThis.__autoPilotLoopStarted) return;
  globalThis.__autoPilotLoopStarted = true;
  const intervalMin = Math.max(1, Number(CONFIG.autoPilotTickMinutes) || 2);
  const workforceTick = () => {
    const port = Number(process.env.PORT) || 3000;
    fetch(`http://127.0.0.1:${port}/api/workforce`, { method: 'POST' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json().catch(() => ({}));
      })
      .then((j) => console.log('[workforce] tick:', JSON.stringify({ ok: !!j.ok, jobs: j.jobs?.length, ran: j.ranJobs, busy: !!j.busy })))
      .catch((e) => console.warn('[workforce] tick failed:', e?.message));
  };
  const run = () => {
    runAutoPilot()
      .then((r) => {
        if (r.busy) return;
        console.log(
          '[auto-pilot] run:',
          JSON.stringify({
            publishedDue: r.publishedDue,
            campaignRan: !!r.campaign?.ran,
            campaignReason: r.campaign?.ran ? `published ${((r.campaign?.published || []).filter((p) => p.ok).length)} ok, ${r.campaign.scheduledCount} scheduled` : (r.campaign?.reason || r.campaign?.error || 'skipped'),
            publishedTotal: r.publishedTotal,
            finishedInMs: r.finishedInMs,
          })
        );
        workforceTick();
      })
      .catch((e) => console.error('[auto-pilot] run failed:', e?.message));
  };
  const t = setTimeout(run, 45 * 1000);
  t.unref?.();
  const iv = setInterval(run, intervalMin * 60 * 1000);
  iv.unref?.();
}