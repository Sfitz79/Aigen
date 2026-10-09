import fs from 'node:fs';
import path from 'node:path';
import { readMarket } from './market.js';
import { dataFile } from './config.js';
import { readCompetitorItems } from './competitor.js';
import { upcomingEvents } from './calendar.js';
import { readRaw } from './knowledge.js';
import { readAutoPilotState } from './autoPilot.js';
import { configuredWebTopics } from './webIntel.js';
import { readSchedule } from './schedule.js';

const IDEAS_FILE = () => dataFile('ideas.json');
const IDEAS_MD = () => dataFile('ideas.md');

const MAX_IDEAS = 300;

function readState() {
  try {
    return JSON.parse(fs.readFileSync(IDEAS_FILE(), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { ideas: [] };
  }
}

function writeState(st) {
  try {
    fs.mkdirSync(path.dirname(IDEAS_FILE()), { recursive: true });
    fs.writeFileSync(IDEAS_FILE(), JSON.stringify(st, null, 2));
  } catch {}
}

function clean(v) {
  if (v == null) return '';
  if (typeof v === 'object') return String(v.title || v.keyword || v.query || v.name || v.text || '');
  return String(v);
}

// Only let PC-relevant signals through — a treadmill deal is not a PCTG campaign idea.
const PC_TERMS = /(pc|gpu|cpu|ryzen|rtx|nvidia|amd|intel|ssd|nvme|ram|ddr4|ddr5|monitor|keyboard|mouse|case|fan|cooler|motherboard|gaming|laptop|water|psu|power supply|oled|fps|graphics|card|build|prebuilt|benchmark|wifi|broadband|internet)/i;

function pcRelevant(s) {
  return PC_TERMS.test(String(s || ''));
}

function textList(arr, n = 3) {
  return (arr || [])
    .map(clean)
    .map((s) => s.replace(/\[object\s+Object\]/g, ' ').replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean)
    .slice(0, n);
}

function slug(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

/* ------------------------------------------------------------------ */
/* Idea builders                                                       */
/* ------------------------------------------------------------------ */

function campaignIdeas() {
  const m = readMarket();
  const trends = textList(m?.brief?.trends, 2).filter(pcRelevant);
  const items = textList(m?.items, 3).filter(pcRelevant);
  const comp = readCompetitorItems()
    .slice()
    .sort((a, b) => ((b.reactions || 0) + (b.comments || 0) + (b.shares || 0)) - ((a.reactions || 0) + (a.comments || 0) + (a.shares || 0)));
  const hot = textList(comp.map((c) => c.title), 1);
  const events = upcomingEvents(14).filter((e) => e.daysUntil >= -1).slice(0, 3);

  const ideas = [];

  if (trends.length) {
    ideas.push({
      type: 'campaign',
      topic: `Ride the trend: ${trends[0]}`,
      why: `Market pulse shows buyers chasing "${trends[0]}${trends[1] ? `" and "${trends[1]}` : ''}" right now.`,
      action: 'Turn it into a 6-slide TikTok/Instagram carousel comparing what a custom PCTG build offers vs a prebuilt at the same price; add an FAQ-schema blog page for the same query.',
    });
  }

  if (hot.length) {
    ideas.push({
      type: 'campaign',
      topic: `Beat the competition where they score: ${hot[0]}`,
      why: `The most-engaged competitor post we track is about "${hot[0]}".`,
      action: 'Publish a better version: same topic, real build photos, build-to-order price, UK delivery. Reply/quote-post on the platform to capture the same audience.',
    });
  }

  if (events.length) {
    const e = events[0];
    ideas.push({
      type: 'campaign',
      topic: `Steal the calendar moment: ${e.type}: ${e.name}`,
      why: `${e.name} is ${e.daysUntil === 0 ? 'today' : e.daysUntil > 0 ? `in ${e.daysUntil} day(s)` : 'just past'}. Calendar hooks outperform generic adverts.`,
      action: `Run a deadline-driven offer post (e.g. "ordered before ${e.name}, built + QC'd before") and schedule a follow-up 48h before the event.`,
    });
  }

  if (items.length && ideas.length < 3) {
    ideas.push({
      type: 'campaign',
      topic: `Buy-intent flash campaign: ${items[0]}`,
      why: `Buyers are actively looking for "${items[0]}" on tracked boards.`,
      action: 'Publish a "how to buy it right" guide pinned to budget tiers, then a build-bundle offer matching the exact need.',
    });
  }

  return ideas.slice(0, 3);
}

function contentIdeas() {
  const m = readMarket();
  const items = textList(m?.items, 3).filter(pcRelevant);
  const raw = readRaw();
  const pillars = textList(raw.map((r) => (typeof r === 'object' ? r.topic : r)), 2);
  const ap = readAutoPilotState();
  const lastTopic = clean(ap.lastTopic).slice(0, 120);
  const ideas = [];

  if (lastTopic) {
    ideas.push({
      type: 'content',
      topic: 'Follow-up the last campaign angle',
      why: 'The most recent auto-campaign ran on this: "' + lastTopic + '".',
      action: 'Post the "part 2": the honest buyer guide (what to check, what is a waste of money) — builds authority off the same search wave before it dies.',
    });
  }

  if (items.length) {
    ideas.push({
      type: 'content',
      topic: `Buyer guide: ${items[0]}`,
      why: `It is on buyer radars today ("${items[0]}").`,
      action: 'Write a 800-word UK guide (GBP budgets, where to buy, warranty) + 1-minute reel version for TikTok/Reels.',
    });
  }

  ideas.push({
    type: 'content',
    topic: pillars.length ? `Pillar amplifier: ${pillars[0]}` : 'Pillar amplifier: build quality',
    why: pillars.length ? `Brand pillar "${pillars[0]}" is already in the brain.` : 'Default pillar: our QC + testing advantage.',
    action: 'Produce a "build diary" video: cable management, stress-test pass, benchmark sheet — proof over promises.',
  });

  return ideas.slice(0, 3);
}

function improveIdeas() {
  const sched = readSchedule();
  const pending = sched.filter((s) => s.status === 'scheduled' || s.status === 'pending');
  const errors = sched.filter((s) => s.status === 'error');
  const ideas = [];

  if (errors.length) {
    ideas.push({
      type: 'improve',
      topic: `Repair ${errors.length} failed scheduled post(s)`,
      why: `${errors.length} post(s) on the schedule board errored and are sitting dead.`,
      action: 'Open the Social tab, filter status=error, check each error string, re-publish or delete. Prevents audience dead-ends.',
    });
  }

  if (pending.length === 0 && sched.length > 0) {
    ideas.push({
      type: 'improve',
      topic: 'Schedule board is draining — refill it',
      why: 'No future posts are queued, so the content machine will run dry.',
      action: 'Trigger an auto-campaign now (Workforce > Run all) or batch-schedule 5–7 posts for the week.',
    });
  }

  // Read the queued business tasks so improvements map to the real roadmap.
  try {
    const st = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'docs', 'genie-state.json'), 'utf8').replace(/^\uFEFF/, ''));
    const open = (st.queuedTasks || []).filter((t) => !/DONE|FIXED|VERIFIED/i.test(String(t.notes || '')));
    if (open.length) {
      const t = open[0];
      ideas.push({
        type: 'improve',
        topic: `Push the top open business task: ${String(t.task || t.title || '').slice(0, 100)}`,
        why: 'This is the highest-priority queued item not yet cleared in genie-state.',
        action: 'Knock it down today: smallest first step + assign to the right agent; update state when done.',
      });
    }
  } catch {}

  if (ideas.length < 2) {
    ideas.push({
      type: 'improve',
      topic: 'Hunt the next 404 / dead-ref before it ships',
      why: 'Every stale URL logged is a trust signal we gave away for free.',
      action: 'Re-run the media existence check across schedule/brand-kit/adverts data files and purge or re-generate missing assets.',
    });
  }

  return ideas.slice(0, 3);
}

function learnIdeas() {
  const topics = configuredWebTopics();
  const m = readMarket();
  const trends = textList(m?.brief?.trends, 1).filter(pcRelevant);
  const ideas = [];

  if (topics.length) {
    ideas.push({
      type: 'learn',
      topic: `Research "${topics[0]}"`,
      why: 'It is a configured web-intel topic and the research loop is on rotation.',
      action: 'Study 5–10 sources, write a findings note into docs/, then turn one insight into a campaign or app improvement.',
    });
  }

  if (trends.length) {
    ideas.push({
      type: 'learn',
      topic: `Understand the "${trends[0]}" wave`,
      why: 'It is trending on our tracked market feeds right now.',
      action: 'Research who is buying, why, and what they Google next — then win that search with a guide + AEO optimisation.',
    });
  }

  ideas.push({
    type: 'learn',
    topic: 'Study a competitor gap this week',
    why: 'Competitor engagement moves every 48h; a gap found today is content tomorrow.',
    action: 'Pick one rival (Scan/OCUK/CyberPower/PC Specialist), note what they post that we don’t, and beat it.',
  });

  return ideas;
}

/* ------------------------------------------------------------------ */
/* Run                                                                */
/* ------------------------------------------------------------------ */

export async function runIdeation() {
  const groups = [campaignIdeas(), contentIdeas(), improveIdeas(), learnIdeas()];
  const fresh = groups.flat();
  if (!fresh.length) {
    return { status: 'ok', created: 0, total: 0, note: 'No ideas generated this pass — nothing new in the signals.' };
  }

  const st = readState();
  const seen = new Set((st.ideas || []).map((i) => i.key));
  const now = new Date().toISOString();
  const created = [];

  for (const idea of fresh) {
    const key = `${idea.type}:${slug(idea.topic)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    created.push({ key, ...idea, at: now });
  }

  if (!created.length) {
    return {
      status: 'ok',
      created: 0,
      total: st.ideas.length,
      note: `No NEW ideas this pass — ${st.ideas.length} idea(s) already on file (run a force tick if the market changed).`,
    };
  }

  const merged = [...created, ...(st.ideas || [])].slice(0, MAX_IDEAS);
  writeState({ updatedAt: now, runCount: Number(st.runCount || 0) + 1, ideas: merged });

  // Human-readable brief, newest first, so the Boss can read the machine's plan.
  try {
    const lines = [
      '# Genie — 24/7 idea stream',
      `Updated: ${now} · Run #${Number(st.runCount || 0) + 1} · ${merged.length} idea(s) on file`,
      '',
    ];
    for (const i of merged) {
      lines.push(`## [${String(i.type).toUpperCase()}] ${i.topic}`);
      lines.push(`- **Why now:** ${i.why}`);
      lines.push(`- **Action:** ${i.action}`);
      lines.push(`- **Logged:** ${i.at}`);
      lines.push('');
    }
    fs.writeFileSync(IDEAS_MD(), lines.join('\n'));
  } catch {}

  return {
    status: 'ok',
    created: created.length,
    total: merged.length,
    note: `Filed ${created.length} new idea(s) (${merged.length} on file): ${created.map((i) => i.type).join(', ')} — see .local/ideas.md`,
  };
}