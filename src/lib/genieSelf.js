import fs from 'node:fs';
import { CONFIG, dataFile } from './config.js';
import path from 'node:path';
import { refreshModelIntel } from './modelIntel.js';
import { reviewApp } from './appReview.js';
import { researchTopic, configuredWebTopics } from './webIntel.js';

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

/**
 * @param {boolean} applyChanges  Explicit consent to WRITE source.
 *
 * Boss instruction 2026-10-04, and the reason this flag exists: autoMaintain was
 * the real auto-apply path in this system, NOT the workforce job. The workforce
 * self-improve job was gated, but startSelfImprovementLoop() called this function
 * directly on its own 60-minute timer - started as a side effect of ANY chat
 * request - so app review with apply:'auto' kept rewriting source unsupervised at
 * 03:00 no matter what the workforce gate said.
 *
 * So the write is now behind consent rather than behind a schedule. Without this
 * flag the review is still RUN, in report mode, so the Boss gets the findings and
 * the self-improvement still learns; it just does not touch the repo.
 */
let readOnlyMaintenance=null;
export async function autoMaintain(options = {}) {
  if(options.applyChanges===true)return maintainOnce(options);
  if(readOnlyMaintenance)return readOnlyMaintenance;
  readOnlyMaintenance=maintainOnce({...options,applyChanges:false});
  try{return await readOnlyMaintenance;}finally{readOnlyMaintenance=null;}
}
async function maintainOnce({ force = false, applyChanges = false } = {}) {
  const st = readState();
  const modelIntelHours = Number(CONFIG.modelIntelRefreshHours || 12);
  const appReviewHours = Number(CONFIG.appReviewHours || 24);
  const webResearchHours = Number(CONFIG.webResearchHours || 24);
  const out = { modelIntel: { ran: false, skipped: '' }, review: { ran: false, skipped: '', applied: 0 }, research: { ran: false, skipped: '' } };

  try {
    if (force || due(st, 'modelIntelAt', modelIntelHours)) {
      const r = await refreshModelIntel({ online: true, distill: true });
      out.modelIntel = { ran: true, fetched: r.fetched, failed: r.failed, modelCount: r.modelCount, distill: r.distill };
      st.modelIntelAttemptAt = new Date().toISOString();
      if(Number(r.fetched)>0&&!r.distill?.error)st.modelIntelAt=st.modelIntelAttemptAt;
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
      const r = await reviewApp({ apply: applyChanges ? 'auto' : 'report' });
      out.review = {
        ran: true,
        suggested: r.suggestions.length,
        applied: r.applied.appliedCount,
        // Named, not silent: a skipped write must not look identical to a clean run.
        reportOnly: !applyChanges,
        error: r.reviewError || '',
      };
      st.reviewAttemptAt = new Date().toISOString();
      if(!r.reviewError)st.reviewAt=st.reviewAttemptAt;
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
    // No applyChanges: this timer is unattended, which is the whole problem.
    // Report-only so the findings are captured and nothing is written.
    autoMaintain({ applyChanges: false })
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