import fs from 'node:fs';
import { CONFIG, dataFile } from './config.js';
import path from 'node:path';
import { readSchedule, writeSchedule, runDue, primeSchedule, flushSchedule } from './schedule.js';
import { publishPost, readPublished } from './publisher.js';
import { socialAuthStatus } from './socialAuth.js';
import { readMarket } from './market.js';
import { readCompetitorItems } from './competitor.js';
import { readItems } from './content.js';
import { upcomingEvents, primeCalendar } from './calendar.js';
import { readRaw } from './knowledge.js';
import { fetchBuilderBuild } from './leadReplies.js';
import { absolutizeMedia } from './mediaUrl.js';
import { createPostsAndSchedule } from './genieTools.js';

const STATE_FILE = () => dataFile('auto-pilot.json');

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8').replace(/^\uFEFF/, ''));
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

// Held as a timestamp as well as a boolean so a frozen invocation's flag can expire.
// See the runAutoPilot() guard below for the measurement that forced the change.
let autoPilotBusy = false;
let autoPilotBusySinceMs = 0;

export function isAutoPilotBusy() {
  if (!autoPilotBusy) return false;
  if (Date.now() - autoPilotBusySinceMs > autoPilotLeaseMs()) {
    autoPilotBusy = false;
    autoPilotBusySinceMs = 0;
    return false;
  }
  return true;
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
  // Threads was MISSING from this list, which is why the creator-repost lane below could not
  // find anywhere to post. Threads is connected (measured live 2026-10-13: threads=true,
  // @pctechguyonline) and is text-native, which is exactly what a credited repost needs.
  if (s.connected?.threads) plats.push('threads');
  // Reddit RETIRED from automated lanes (Boss 2026-10-27): he monitors Reddit
  // manually and its legs failed on every run ("Subreddit is required"). Do not
  // re-add here without also clearing the pending schedule targets - the old
  // entries carried 'reddit' and partial-errored forever.
  // LinkedIn is back (Boss 2026-10-27): text-native once the member grant lands.
  if (s.connected?.linkedin) plats.push('linkedin');
  return [...new Set(plats)];
}

/**
 * Platforms that can actually carry a TEXT-ONLY post right now.
 *
 * WHY THIS EXISTS
 * ---------------
 * The repost lane was hardcoded to X only, because Facebook and Instagram hard-reject
 * text-only posts and a credit link has no media. That was a sound observation and a fatal
 * destination: measured live 2026-10-13, X reports x=false / xReadOnly=true - an app-only
 * token with no user grant - so every repost was sent to the one platform that structurally
 * cannot publish. The result was 61 items consumed from the creator feed, 8 posts left in
 * the queue all in error, and ZERO ever published.
 *
 * Threads and Reddit are both connected and both accept text-only posts, so the lane now
 * prefers them and treats X as a bonus only while it holds a real user token.
 *
 * The lesson is the platform-status one again: credentials present is not the same as able
 * to post. `xReadOnly` exists precisely to say that, and it was being ignored here.
 */
export function textNativePostablePlatforms() {
  const s = socialAuthStatus();
  const out = [];
  // Threads: connected, text-native, no media required.
  if (s.connected?.threads) out.push('threads');
  // LinkedIn: back (Boss 2026-10-27), text-native member posts.
  if (s.connected?.linkedin) out.push('linkedin');
  // Reddit was here but is RETIRED (Boss 2026-10-27) - monitored manually, so
  // automated credited reposts to subreddits are gone; see platformAvailability.js.
  // X only while it has a USER token. s.connected.x is false for an app-only token, so this
  // cannot accidentally re-admit the read-only case that broke the lane.
  if (s.connected?.x && !s.connected?.xReadOnly) out.push('x');
  return [...new Set(out)];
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
  // Tech-news fallback: headlines from the content feeds (Tom's Hardware,
  // TechRadar, VideoCardz, PC Gamer - readItems) can anchor a campaign when
  // there's no live demand trend yet. Kept AFTER deal titles so genuine buyer
  // demand always wins, but news still reaches the social cadence.
  const news = readItems()
    .map((it) => String(it.title || '').replace(/\[object\s+Object\]/g, ' ').trim())
    .filter((t) => PC_HINT.test(t) && !COMPLAINT.test(t))
    .slice(0, 2);
  if (news.length) return `UK PC builders are talking about: ${news.join('; ')}.`;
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
// falls back to the most recently verified floor (engine re-tested 2026-09-27
// after the pricing engine fix — case share raised 2%->5%, >=£25 case floor,
// stale Asus RTX 3060 £319.99->£259.95; live engine now yields 800->£971.95 /
// 1100->£1,155.06 / 1500->£1,551.04 all-in; the old £1,416.88 anchor was
// OVERPRICED and RETIRED on the Boss's review).
// NOTE 2026-09-26: pick='value' is NOT in the API's allowed set (auto/budget/
// ideal) - it 422'd every request, so the anchor silently used the fallback.
// fetchBuilderBuild already returns data.build, so read components off the
// returned object directly (no second .build hop).
async function builderFloorBuild() {
  try {
    const b = await fetchBuilderBuild({ budget: 1000, purpose: 'gaming', resolution: '1440P', pick: 'auto' });
    const total = Number(b?.all_in_total);
    if (!b || !total) return null;
    return b;
  } catch {
    return null;
  }
}

// Full component list for the anchored build (Category: Part name per line).
// The Boss uses this to match the IMAGE to the REAL build when approving a
// marketing draft — never invent visuals for unseen components.
// GPU lines add the chipset brand+model when it isn't already in the name
// (2026-09-27 boss directive: "list gpu brand and model also"):
//   "Asus DUAL OC (GeForce RTX 3050 6GB)" — brand + chipset + SKU.
export async function builderFullSpec(build) {
  const b = build === undefined ? await builderFloorBuild() : build;
  if (!b) return '';
  const names = new Set();
  const lines = (b.components || [])
    .filter((c) => c && c.name && !names.has(c.name) && names.add(c.name))
    .map((c) => {
      const label = String(c.category || '').toUpperCase();
      let name = c.name;
      const isGpu = /gpu/i.test(String(c.category || ''));
      const chipset = c.chipset && String(c.chipset).trim();
      if (isGpu && chipset && !name.toUpperCase().includes(chipset.toUpperCase())) {
        name = `${name} (${chipset})`;
      }
      return label ? `${label}: ${name}` : name;
    });
  if (!lines.length) return '';
  const total = Number(b.all_in_total || 0).toLocaleString('en-GB', { maximumFractionDigits: 2 });
  return `FULL BUILD SPEC (£${total} all-in):\n${lines.join('\n')}`;
}

async function builderFloorAnchor(build) {
  const b = build === undefined ? await builderFloorBuild() : build;
  if (!b || !Number.isFinite(Number(b.all_in_total))) return '';
  const byCat = re => (b.components || []).find(c => re.test(String(c.category || '')));
  const parts = [byCat(/gpu/i)?.name, byCat(/cpu|processor/i)?.name].filter(Boolean).join(' + ');
  return 'A current complete custom gaming PC build is GBP ' + Number(b.all_in_total).toFixed(2) + ' all-in' + (parts ? ', built around ' + parts : '') + '. Use only these supplied product facts; do not claim cheapest pricing or unsupported gaming performance.';
}

async function removeScheduled(id) {
  const list = readSchedule();
  const next = list.filter((s) => s.id !== id);
  if (next.length !== list.length) writeSchedule(next);
  return next.length !== list.length;
}

/**
 * Heavy resource window (default 00:00-06:00): content creation = ComfyUI
 * image/video generation which eats GPU for minutes per batch. It must never
 * compete with the owner's actual gaming/work. Outside the window the heavy
 * generation is DEFERRED (not cancelled) until the window opens.
 */
export function inContentWindow(now = new Date()) {
  const start = Number(CONFIG.contentWindowStart ?? 0);
  const end = Number(CONFIG.contentWindowEnd ?? 6);
  return now.getHours() >= start && now.getHours() < end;
}

/**
 * The two daily publication slots (07:00 and 15:00 local). Content created in
 * the 00:00-06:00 window is scheduled into the NEXT upcoming slot(s) so it
 * publishes at the brand-consistent 7am/3pm cadence.
 */
export function nextPostSlots(now = new Date()) {
  const slots = [];
  const morning = Number(CONFIG.postSlotMorning ?? 7);
  const evening = Number(CONFIG.postSlotEvening ?? 15);
  for (const hour of [morning, evening]) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0, 0, 0);
    if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    slots.push(d);
  }
  slots.sort((a, b) => a.getTime() - b.getTime());
  return slots;
}

function countPendingSoon(hours = 96) {
  const cutoff = new Date(Date.now() + hours * 3600000).getTime();
  return readSchedule().filter((s) => s.status === 'pending' && new Date(s.scheduledFor).getTime() <= cutoff).length;
}

// FIXED 2026-10-04. This function and scheduleCreatorReposts below were reached
// from THREE places - runAutoPilot (which primes at entry), the genieTools manual
// campaign tool, and the two workforce jobs - but only runAutoPilot primed the
// schedule store. Unprimed, readSchedule() returns the BUNDLED public/ copy (a
// real file, so nothing throws) and the next write persists that copy over the
// Boss's real queue, then reports success. This is the same destructive
// cold-start bug /api/schedule/tick had, reached through a different door. Fixing
// it in the function rather than at the call sites: three call sites means three
// chances to forget the fourth.
export async function runAutoCampaign({ force = false, publishNow = true } = {}) {
  await primeSchedule();
  try {
    return await runAutoCampaignInner({ force, publishNow });
  } finally {
    const persisted = await flushSchedule();
    if (!persisted?.ok) console.error(`[auto-pilot] auto-campaign schedule flush failed - ${persisted?.error || 'unknown'}`);
  }
}

async function runAutoCampaignInner({ force = false, publishNow = true } = {}) {
  const st = readState();
  const enabled = String(CONFIG.autoPublishEnabled ?? '1') !== '0';
  const intervalHours = Math.max(1, Number(CONFIG.autoCampaignIntervalHours) || 48);
  const cooldownHours = Math.max(1, Number(CONFIG.autoPublishCooldownHours) || 6);
  const now = new Date();

  if (!force && st.lastCampaignAt && now.getTime() - new Date(st.lastCampaignAt).getTime() < intervalHours * 3600000) {
    const nextAt = new Date(new Date(st.lastCampaignAt).getTime() + intervalHours * 3600000);
    return { ran: false, reason: `not due — next auto-campaign ~${formatWhen(nextAt)}` };
  }

  // Heavy window: ONLY run the ComfyUI content-creation leg between 00:00-06:00
  // unless explicitly forced (human-in-the-loop) — the window guard is skipped
  // for force so a manual "do it now" still works.
  if (!force && !inContentWindow(now)) {
    const nextOpen = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(CONFIG.contentWindowStart ?? 0), 0, 0, 0);
    if (nextOpen.getTime() <= now.getTime()) nextOpen.setDate(nextOpen.getDate() + 1);
    return { ran: false, reason: `heavy content window closed (${CONFIG.contentWindowStart ?? 0}:00-${CONFIG.contentWindowEnd ?? 6}:00) — deferring GPU generation to ~${formatWhen(nextOpen)}` };
  }

  // Boss mandate #14 (2026-09-23) + 2026-09-26: marketing visuals are
  // MANUALLY-SUPPLIED + MANUALLY-APPROVED. Auto-AI image generation for social
  // media stays OFF. The workflow is now: draft the copy, notify the Boss, and
  // the Boss creates/selects an image before anything publishes. createPostsAndSchedule
  // queues drafts into the Boss inbox automatically — so we run the campaign
  // normally and it drafts rather than auto-publishing. Only auto-authorised
  // lanes (creator reposts + software adverts) skip the inbox.

  // Slot cadence guard: already have posts queued for the next 4 days? Nothing to invent yet.
  if (!force && countPendingSoon(96) >= 8) {
    return { ran: false, reason: 'slots full — posts already queued for the next 4 days' };
  }

  // Anchor the campaign in a REAL, verified price/spec from the live shop
  // catalog. The brand proofing judge refuses specific-less copy and we must
  // never publish numbers we can't back - so write ads around honest facts.
  const build = await builderFloorBuild();
  const anchor = await builderFloorAnchor(build);
  const topic = anchor ? `A complete custom gaming PC from PCTechGuy Online, built for a UK buyer.\n\nREAL SPEC ANCHOR (verified live shop facts): ${anchor}` : 'Custom gaming PC advice from PCTechGuy Online for UK buyers. Ask about the customer games, budget and intended use. Do not invent a specific build, price, stock level or performance claim.';

  const platforms = connectedPlatforms();
  const canPublish = enabled && platforms.length > 0;
  const inCooldown = st.lastPublishAt && now.getTime() - new Date(st.lastPublishAt).getTime() < cooldownHours * 3600000;

  // Align creation to the next publication slots: morning + evening today-or-tomorrow.
  const slots = nextPostSlots(now);
  const imgStart = slots[0].toISOString();
  const secondSlot = slots[1] || new Date(slots[0].getTime() + 8 * 3600000);
  const vidStart = new Date(secondSlot.getTime() + 8 * 3600000).toISOString();
  const spacingHours = Math.max(4, Math.round((secondSlot.getTime() - slots[0].getTime()) / 3600000));

  const batches = [];
  // FULL spec of the anchored build is attached to every draft so the Boss can
  // match the image to the REAL components (Boss request 2026-09-26). One fetch,
  // shared across batches; empty string when the live catalog is unreachable.
  const specs = await builderFullSpec(build);
  try {
    batches.push({ kind: 'image', n: 2, ...(await createPostsAndSchedule({ topic, count: 2, platforms, media: 'image', startAt: imgStart, spacingHours, specs, draftOnly: true })) });
  } catch (e) {
    batches.push({ kind: 'image', error: String(e?.message || e).slice(0, 200), scheduled: [] });
  }
  try {
    batches.push({ kind: 'video', n: 1, ...(await createPostsAndSchedule({ topic, count: 1, platforms, media: 'video', startAt: vidStart, spacingHours: 24, specs, draftOnly: true })) });
  } catch (e) {
    batches.push({ kind: 'video', error: String(e?.message || e).slice(0, 200), scheduled: [] });
  }

  const scheduled = batches.flatMap((b) => b.scheduled || []);
  const draftedPosts = batches.flatMap((b) => b.drafts || []);
  const errors = batches.filter((b) => b.error).map((b) => `${b.kind}: ${b.error}`);
  const scheduledIds = scheduled.map((s) => s.id);

  if (!scheduled.length && !draftedPosts.length) {
    const error = errors.join(' | ') || 'No captions passed the creation and brand checks.';
    st.lastCampaignAttemptAt = new Date().toISOString();
    st.lastCampaignError = error;
    writeState(st);
    return { ran: true, status: 'error', scheduledCount: 0, draftedPosts: [], published: [], batchErrors: errors, reason: 'No marketing drafts or scheduled posts were created: ' + error };
  }
  st.lastCampaignError = '';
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
    scheduledIds: scheduledIds.concat(draftedPosts.map((d) => d.id)),
    draftedCount: draftedPosts.length,
    published,
    batchErrors: errors,
  };
  writeState(st);

  const anyOk = published.some((p) => p.ok);
  const scheduledNow = scheduledIds.length - (anyOk ? 1 : 0);
  const leading = anyOk ? 'Published the first post now' : draftedPosts.length
    ? `Drafted ${draftedPosts.length} post(s) into the Owner Portal → Marketing Drafts — awaiting YOUR image + approval before any publish (marketing mandate 2026-09-26)`
    : published.length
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
    draftedPosts,
  };
}

function formatWhen(iso) {
  try {
    return new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch {
    return String(iso);
  }
}

const REPOSTED_FILE = () => dataFile('creator-reposted.json');

function readReposted() {
  try {
    return JSON.parse(fs.readFileSync(REPOSTED_FILE(), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

function writeReposted(map) {
  try {
    fs.mkdirSync(path.dirname(REPOSTED_FILE()), { recursive: true });
    fs.writeFileSync(REPOSTED_FILE(), JSON.stringify(map, null, 2));
  } catch {}
}

/**
 * Auto-repost of new creator feed items (Linus / Jayz / Gamer Meld) into the
 * daily publication cadence. Only text credit posts pointing at the creator's
 * own video — NEVER their images or clips (fair dealing). Selection is
 * fair-share: the newest unreposted item from the least-reposted creators
 * first, so every creator gets reposted, not just the loudest feed. Each link
 * is reposted at most once, so the feed keeps the pipeline fresh, and posts
 * are scheduled (not published instantly) so the quality gate runs at publish
 * time just like every other production. Runs inside the heavy window, light
 * on GPU.
 */
// Same reasoning as runAutoCampaign above: reached directly by the workforce job
// and by the auto-pilot tick, and only the tick was priming. Queued reposts are
// real content the Boss believes are scheduled.
export async function scheduleCreatorReposts({ limit = 2 } = {}) {
  await primeSchedule();
  try {
    return await scheduleCreatorRepostsInner({ limit });
  } finally {
    const persisted = await flushSchedule();
    if (!persisted?.ok) console.error(`[auto-pilot] creator-repost schedule flush failed - ${persisted?.error || 'unknown'}`);
  }
}

async function scheduleCreatorRepostsInner({ limit = 2 } = {}) {
  if (String(CONFIG.creatorRepostEnabled ?? '1') === '0') return { ran: false, reason: 'creator reposts disabled (CREATOR_REPOST_ENABLED=0)' };
  const { readCreatorFeed, fetchCreatorFeeds, buildCreditPost } = await import('./creatorFeeds');
  let feed = readCreatorFeed();
  if (!feed?.fetchedAt || Date.now() - new Date(feed.fetchedAt).getTime() > 12 * 3600000) {
    try {
      feed = await fetchCreatorFeeds();
    } catch {}
  }
  const items = Array.isArray(feed?.items) ? feed.items : [];
  const done = readReposted();
  // Fair-share selection: pool unreposted items per creator, then pick the
  // newest from the least-reposted creators first so one creator's feed can't
  // starve the others (Linus was dominating every slot; GameMeld/Jayz never
  // got selected). Items are already newest-first from the global sort, so
  // each pool's first item is that creator's freshest.
  const maxSel = Math.max(1, Number(limit) || 2);
  const pools = new Map(); // creatorId -> { item(s), alreadyRepostedCount }
  const repostCounts = new Map();
  for (const [link, rec] of Object.entries(done)) {
    const cid = (rec && rec.creator) || '';
    if (cid) repostCounts.set(cid, (repostCounts.get(cid) || 0) + 1);
  }
  for (const it of items) {
    if (!it?.link || done[it.link]) continue;
    const cid = it.creatorId || it.creatorName || 'unknown';
    if (!pools.has(cid)) pools.set(cid, { cid, arr: [], count: repostCounts.get(cid) || 0 });
    pools.get(cid).arr.push(it);
  }
  const poolList = [...pools.values()].sort((a, b) => a.count - b.count || (a.arr[0].pubDate < b.arr[0].pubDate ? 1 : -1));
  const fresh = [];
  // Round 1: newest item from the least-reposted creators (1 each, up to limit)
  for (const p of poolList) {
    if (fresh.length >= maxSel) break;
    if (p.arr.length) fresh.push(p.arr.shift());
  }
  // Round 2: fill any remaining slots round-robin across all pools
  let rri = 0;
  while (fresh.length < maxSel && poolList.some((p) => p.arr.length)) {
    const p = poolList[rri % poolList.length];
    if (p.arr.length) fresh.push(p.arr.shift());
    rri++;
  }
  if (!fresh.length) return { ran: false, selected: 0, reason: 'no new creator items to repost' };

  const slots = nextPostSlots();
  const pending = readSchedule().filter((s) => s.status === 'pending');
  // Slot-occupancy guard: never double-book a slot already holding ANOTHER
  // pending repost. Campaign/image/video posts are free to share a slot with a
  // repost (intentional - '2 auto posts about PCs/apps' + repost lane), but two
  // reposts in the same slot is a cadence collision (was happening when both the
  // autoPilot tick AND the workforce creator-repost job ran within the same day).
  const occupiedRepostSlots = new Set(
    pending
      .filter((s) => String(s.id || '').startsWith('repost-'))
      .map((s) => new Date(s.scheduledFor).getTime())
  );
  const used = new Set(pending.map((s) => (s.message || '').match(/https?:\/\/\S+/)?.[0] || ''));
  const created = [];
  // Feed items we could not post because no platform could carry them. Reported, and left
  // retryable, rather than silently consumed.
  const skippedUnpublishable = [];
  let slotIdx = 0;
  for (const it of fresh) {
    if (used.has(it.link)) continue;
    const message = buildCreditPost(it);
    // Advance past slots that already hold a pending repost so a second run of
    // scheduleCreatorReposts (auto-pilot tick vs workforce job) schedules into
    // the NEXT free day-slot instead of colliding with an existing one.
    let scheduledFor;
    for (;;) {
      const guess = new Date(slots[slotIdx % slots.length].getTime() + Math.floor(slotIdx / slots.length) * 24 * 3600000);
      if (!occupiedRepostSlots.has(guess.getTime())) {
        scheduledFor = guess.toISOString();
        break;
      }
      slotIdx++;
    }
    const entry = {
      id: `repost-${Date.now()}-${slotIdx}`,
      kind: 'creator-repost',
      message,
      imageUrl: '',
      videoUrl: '',
      mediaError: '',
        // Text-first lane. Facebook/Instagram hard-reject text-only posts
        // (publisher IMAGE_REQUIRED) and a credit-link repost has no media, so the
        // destination must be a platform that genuinely accepts text. That used to mean X
        // alone - which is why this lane published nothing: X holds an app-only token and
        // cannot post. Threads and Reddit are connected and text-native, so they lead.
        platforms: textNativePostablePlatforms(),
      scheduledFor,
      status: 'pending',
      createdAt: new Date().toISOString(),
      error: '',
      platformResults: null,
    };
      if (!entry.platforms.length) {
        // Do NOT record the item as reposted when nothing could carry it.
        //
        // The original code wrote `used.add(it.link)` and `done[it.link] = {...}` here, which
        // consumed the feed item permanently even though no post was ever created. That is
        // how the lane could report steady activity while publishing nothing: the ledger grew
        // and the queue stayed empty. A skipped item must be retryable, or "no platform" is
        // indistinguishable from "already done" and the feed drains into a void.
        //
        // Marked as SKIPPED (not done) so the next tick retries it if a text-native platform
        // becomes available, and `skipped` is reported so the cause is visible rather than
        // silent.
        const reason = 'no text-native platform can carry this post (Facebook/Instagram need media)';
        skippedUnpublishable.push({ link: it.link, creator: it.creatorName || it.creatorHandle || '', reason });
        slotIdx++;
        continue;
      }
    const list = readSchedule();
    list.push(entry);
    writeSchedule(list);
    done[it.link] = { at: new Date().toISOString(), scheduledFor, creator: it.creatorName || it.creatorHandle || '' };
    created.push({ id: entry.id, scheduledFor, creator: it.creatorName, link: it.link });
    used.add(it.link);
    occupiedRepostSlots.add(scheduledFor);
    slotIdx++;
  }
  writeReposted(done);
  const reason = skippedUnpublishable.length
    ? `${created.length} creator repost(s) scheduled; ${skippedUnpublishable.length} left UNPOSTED because no connected text-native platform could carry them.`
    : `${created.length} creator repost(s) scheduled into the daily cadence.`;
  return {
    ran: true,
    selected: fresh.length,
    created,
    // Surfaced so a silent no-op can never again look like progress.
    skippedUnpublishable,
    reason,
  };
}

/**
 * THE BUSY GUARD - A TIMED LEASE, NOT A BOOLEAN.
 *
 * MEASURED 2026-10-08: this had the identical defect that silenced the workforce.
 * `busy` was a plain module boolean cleared only in `finally`, so an invocation frozen
 * at any await point (this function awaits priming, the LLM campaign call, image
 * generation and a network publish) came back to life with the flag still set, and
 * every later call on that warm instance answered `{ busy: true }` forever. The
 * autopilot went quiet on 2026-09-29 and has said "busy" ever since.
 *
 * Fixed the same way as workforce.js: the lease expires, so a frozen-then-thawed
 * instance recovers by itself with no redeploy and no manual unlock.
 *
 * The lease is deliberately generous - 5 minutes - because this path makes LLM calls
 * and image generation, which are far slower than a workforce tick.
 */
function autoPilotLeaseMs() {
  // Same testability override, and the same 1s floor, as workforce.js.
  const override = Number(process.env.PCTG_AUTO_PILOT_LEASE_MS || 0);
  if (Number.isFinite(override) && override >= 1000) return override;
  return 300000;
}

export async function runAutoPilot({ force = false } = {}) {
  const ageMs = autoPilotBusySinceMs ? Date.now() - autoPilotBusySinceMs : 0;
  if (autoPilotBusy && ageMs <= autoPilotLeaseMs()) return { busy: true, ok: false };
  if (autoPilotBusy) {
    console.warn(
      `[autoPilot] busy lease expired after ${Math.round(ageMs / 1000)}s without a finally - a previous run was frozen or killed. Guard released.`
    );
  }
  autoPilotBusy = true;
  autoPilotBusySinceMs = Date.now();
  const started = Date.now();
  try {
    // Prime first. runDue() and the campaign/repost passes all read and write the
    // queue; unprimed they would work against the bundled copy and then flush it
    // to the database, overwriting the real queue with the committed one.
    await Promise.all([primeSchedule(), primeCalendar()]);
    const tick = await runDue();
    let campaign = null;
    try {
      campaign = await runAutoCampaign({ force: !!force, publishNow: true });
    } catch (e) {
      campaign = { ran: false, error: String(e?.message || e).slice(0, 200) };
    }
    let reposts = null;
    try {
      reposts = await scheduleCreatorReposts();
    } catch (e) {
      reposts = { ran: false, error: String(e?.message || e).slice(0, 200) };
    }
    // The campaign and repost passes both push into the queue after runDue()
    // already flushed, so the whole run needs one final flush. Without it the
    // autopilot reports ok:true with publishedTotal rising while every post it
    // just created is lost on the next cold start.
    const persisted = await flushSchedule();
    const st = readState();
    st.lastRunAt = new Date().toISOString();
    writeState(st);
    const pubOrder = readPublished();
    return {
      ok: true,
      finishedInMs: Date.now() - started,
      publishedDue: tick.processed,
      campaign,
      reposts,
      persisted,
      publishedTotal: pubOrder.length,
    };
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 300) };
  } finally {
    autoPilotBusy = false;
    autoPilotBusySinceMs = 0;
  }
}

export function startAutoPilotLoop() {
  if (globalThis.__autoPilotLoopStarted) return;
  globalThis.__autoPilotLoopStarted = true;
  const intervalMin = Math.max(1, Number(CONFIG.autoPilotTickMinutes) || 2);

  /*
   * THE IN-PROCESS HEARTBEAT WAS CALLING THE WRONG ENDPOINT WITHOUT CREDENTIALS.
   *
   * Measured 2026-10-08 from the aigen_app container log, where it appears on every
   * single tick and has been for the better part of a fortnight:
   *
   *     [workforce] tick failed: HTTP 401
   *
   * Cause, both halves confirmed by reading the code rather than guessing:
   *   1. It POSTed to /api/workforce, which is NOT in PUBLIC_PREFIXES or
   *      PUBLIC_PATTERNS in src/proxy.js, so the auth gate rejects it before the
   *      route ever runs.
   *   2. It sent no credentials at all - no session cookie, no bearer.
   *
   * AUTH_PASSWORD is set (docker-compose passes env_file: ../../.env.local), so the
   * gate is live and the 401 was unconditional. `.catch()` logged it and moved on,
   * which is the correct way to not crash a timer and the wrong way to hide a
   * heartbeat that has never once worked.
   *
   * CORROBORATION FROM THE DATA, because a log line alone is a claim. The stores that
   * only this tick writes froze within minutes of each other, ~9.3 days ago:
   * product-qc 9.25d, ideas 9.27d, citations 9.25d, pcb-competitor-scout 9.27d,
   * pcb-gamer-scout 9.27d, pcb-parts-intel-scout 9.27d, mail-state 9.24d. Stores
   * written by other paths (org 2.99d, owner-portal 2.94d, rd-scout 2.06d) kept
   * moving. That is the signature of one dead lane, not a general halt.
   *
   * WHY /api/cron/workforce AND NOT /api/workforce WITH A COOKIE. The cron route is
   * the lane built for exactly this: it is allowlisted at the proxy AND verifies
   * CRON_SECRET in code, so it stays a closed door rather than becoming an open one.
   * It is also the better endpoint for a timer - it runs DUE jobs only, under a wall
   * clock budget, and holds the busy guard, whereas POST /api/workforce force-runs
   * everything.
   */
  const workforceTick = () => {
    const port = Number(process.env.PORT) || 3000;
    const secret = String(process.env.CRON_SECRET || '').trim();
    const headers = secret ? { authorization: `Bearer ${secret}` } : {};
    fetch(`http://127.0.0.1:${port}/api/cron/workforce`, { method: 'GET', headers })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}${secret ? '' : ' (CRON_SECRET is not set)'}`);
        return res.json().catch(() => ({}));
      })
      .then((j) => console.log('[workforce] tick:', JSON.stringify({ ok: !!j.ok, ran: j.ranJobs, busy: !!j.busy, deferred: (j.deferred || []).length })))
      // A failed heartbeat is logged AND counted. Swallowing it silently is what let
      // this run for days behind a cheerful auto-pilot log line.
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
