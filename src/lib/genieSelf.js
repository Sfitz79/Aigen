import fs from 'node:fs';
import { CONFIG, dataFile } from './config';
import path from 'node:path';
import { refreshModelIntel } from './modelIntel';
import { reviewApp } from './appReview';
import { researchTopic, configuredWebTopics } from './webIntel';

const STATE_FILE = () => dataFile('self-improve.json');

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

function due(st, key, hours) {
  if (!st[key]) return true;
  const spanMs = Math.max(1, Number(hours) || 1) * 3600000;
  return Date.now() - new Date(st[key]).getTime() > spanMs;
}

export async function autoMaintain({ force = false } = {}) {
  const st = readState();
  const modelIntelHours = Number(CONFIG.modelIntelRefreshHours || 12);
  const appReviewHours = Number(CONFIG.appReviewHours || 24);
  const webResearchHours = Number(CONFIG.webResearchHours || 24);
  const out = { modelIntel: { ran: false, skipped: '' }, review: { ran: false, skipped: '', applied: 0 }, research: { ran: false, skipped: '' } };

  try {
    if (force || due(st, 'modelIntelAt', modelIntelHours)) {
      const r = await refreshModelIntel({ online: true, distill: true });
      out.modelIntel = { ran: true, fetched: r.fetched, failed: r.failed, modelCount: r.modelCount, distill: r.distill };
      st.modelIntelAt = new Date().toISOString();
    } else {
      out.modelIntel.skipped = 'not due';
    }
  } catch (e) {
    out.modelIntel = { ran: true, error: String(e?.message || e).slice(0, 160) };
  }

  try {
    const topics = configuredWebTopics();
    if (topics.length && (force || due(st, 'webResearchAt', webResearchHours))) {
      const idx = Math.max(0, topics.findIndex((t) => t === st.webResearchTopic));
      const topic = topics[(idx + 1) % topics.length];
      const r = await researchTopic({ topic, save: true, maxResults: 10, maxPages: 5 });
      out.research = { ran: true, topic, learned: r.learned.length, pagesRead: r.pagesRead };
      st.webResearchAt = new Date().toISOString();
      st.webResearchTopic = topic;
    } else {
      out.research.skipped = topics.length ? 'not due' : 'no topics configured';
    }
  } catch (e) {
    out.research = { ran: true, error: String(e?.message || e).slice(0, 160), topic: st.webResearchTopic || 'first topic' };
  }

  try {
    if (force || due(st, 'reviewAt', appReviewHours)) {
      const r = await reviewApp({ apply: 'auto' });
      out.review = { ran: true, suggested: r.suggestions.length, applied: r.applied.appliedCount, error: r.reviewError || '' };
      st.reviewAt = new Date().toISOString();
    } else {
      out.review.skipped = 'not due';
    }
  } catch (e) {
    out.review = { ran: true, error: String(e?.message || e).slice(0, 160) };
  }

  writeState(st);
  return { ok: true, ...out };
}

let loopStarted = false;

export function startSelfImprovementLoop() {
  if (loopStarted) return;
  loopStarted = true;
  const intervalMin = Math.max(30, Number(CONFIG.selfImproveIntervalMinutes || 60));
  const run = () => {
    autoMaintain()
      .then((r) =>
        console.log(
          '[self-improve] background run:',
          JSON.stringify({
            modelIntel: r.modelIntel.ran ? 'ran' : r.modelIntel.skipped,
            research: r.research.ran ? `ran (${r.research.topic || ''})` : r.research.skipped,
            review: r.review.applied !== undefined && r.review.applied !== null ? `ran (applied ${r.review.applied})` : r.review.skipped,
          })
        )
      )
      .catch((e) => console.error('[self-improve] background run failed:', e?.message));
  };
  const t = setTimeout(run, 60 * 1000);
  t.unref?.();
  const iv = setInterval(run, intervalMin * 60 * 1000);
  iv.unref?.();
}