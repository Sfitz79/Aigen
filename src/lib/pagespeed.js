import { CONFIG } from './config.js';
import { readRuntimeJson, writeRuntimeJson } from './runtimeStore.js';
import { isEphemeralRuntime, readDurable, writeDurable } from './durableStore.js';

const CACHE = ['analytics', 'pagespeed-cache.json'];
const CACHE_KEY = 'pagespeed-cache';
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const STRATEGIES = ['mobile', 'desktop'];
const pending = new Map();

const targetUrl = () => CONFIG.pagespeedUrl || 'https://pctechguyonline.com';
const quotaError = (message) => /quota|RESOURCE_EXHAUSTED/i.test(message || '');
const quotaMessage = 'Google PageSpeed daily quota reached.';

function round1(n) {
  return n == null ? null : Math.round(n * 10) / 10;
}

function extractNumeric(audit) {
  if (!audit || audit.scoreDisplayMode === 'notApplicable' || audit.score === null || audit.score === undefined) return null;
  if (audit.numericValue == null) return null;
  const { numericValue, numericUnit } = audit;
  if (numericUnit === 'millisecond') return { value: Math.round(numericValue), unit: 'ms' };
  return { value: round1(numericValue), unit: numericUnit || '' };
}

async function runForStrategy(url, strategy, apiKey) {
  const params = new URLSearchParams({ url, strategy });
  if (apiKey) params.set('key', apiKey);
  for (const category of ['performance', 'accessibility', 'best-practices', 'seo']) {
    params.append('category', category);
  }
  const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`, {
    signal: AbortSignal.timeout(90000),
  });
  const data = await res.json();
  if (!res.ok || !data.lighthouseResult) {
    const error = new Error(data.error?.message || data.error?.status || `PageSpeed HTTP ${res.status}`);
    error.quota = res.status === 429 || quotaError(error.message);
    throw error;
  }
  const cats = data.lighthouseResult.categories;
  const score = (name) => {
    const c = cats?.[name];
    return c?.score == null ? null : Math.round(c.score * 100);
  };
  const audits = data.lighthouseResult.audits || {};
  const lab = (id) => extractNumeric(audits[id]);
  const field = (id) => {
    const a = audits[id];
    if (!a || !a.displayValue) return null;
    const m = a.displayValue.match(/[\d.]+/);
    return m ? { value: m[0], display: a.displayValue } : { display: a.displayValue };
  };
  const overall = data.lighthouseResult.categories?.performance?.score;
  return {
    strategy,
    scores: {
      performance: score('performance'),
      accessibility: score('accessibility'),
      'best-practices': score('best-practices'),
      seo: score('seo'),
    },
    overallPerformance: overall == null ? null : Math.round(overall * 100),
    lab: {
      fcp: lab('first-contentful-paint'),
      lcp: lab('largest-contentful-paint'),
      tbt: lab('total-blocking-time'),
      cls: lab('cumulative-layout-shift'),
      speedIndex: lab('speed-index'),
      tti: lab('interactive'),
      ttfb: extractNumeric(audits['server-response-time']),
    },
    field: {
      lcp: field('largest-contentful-paint'),
      cls: field('cumulative-layout-shift'),
      inp: field('interaction-to-next-paint'),
      fcp: field('first-contentful-paint'),
      ttfb: field('server-response-time'),
    },
    timestamp: data.lighthouseResult?.fetchTime || new Date().toISOString(),
  };
}

export async function readPageSpeed(overview) {
  const url = targetUrl();
  const local = readRuntimeJson(CACHE, null);
  const durable = isEphemeralRuntime() ? await readDurable(CACHE_KEY) : null;
  const saved = [local, durable].filter((item) => item?.url === url)
    .sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt))[0];
  if (saved) return saved;

  // Older builds stored audits and quota errors in the Google traffic cache.
  const legacy = overview?.pagespeed;
  const quota = quotaError(overview?.errors?.pagespeed || legacy?.error);
  const checkedAt = Date.parse(overview?.asOf);
  const lastGood = legacy?.url === url ? legacy : {};
  const configured = Boolean(lastGood.mobile?.scores || lastGood.desktop?.scores);
  const hasLegacyAudit = Number.isFinite(checkedAt) && (quota || configured);
  const result = {
    url,
    configured,
    checkedAt: hasLegacyAudit ? new Date(checkedAt).toISOString() : null,
    mobile: lastGood.mobile?.scores ? lastGood.mobile : null,
    desktop: lastGood.desktop?.scores ? lastGood.desktop : null,
    nextAttemptAt: hasLegacyAudit ? new Date(checkedAt + DAY).toISOString() : null,
    error: quota ? quotaMessage : configured ? null : 'Waiting for the first PageSpeed audit.',
  };
  if (hasLegacyAudit) await savePageSpeed(result);
  return result;
}

export function pageSpeedDue(report) {
  return !report.nextAttemptAt || Date.now() >= Date.parse(report.nextAttemptAt);
}

export function refreshPageSpeed(previous) {
  if (!pending.has(previous.url)) {
    pending.set(previous.url, auditPageSpeed(previous).finally(() => pending.delete(previous.url)));
  }
  return pending.get(previous.url);
}

async function auditPageSpeed(previous) {
  const latest = await readPageSpeed();
  if (!pageSpeedDue(latest)) return;
  const url = previous.url;
  const apiKey = CONFIG.pagespeedApiKey || '';
  const result = { ...previous, url, error: null };
  let waitMs = DAY;

  for (const strategy of STRATEGIES) {
    try {
      result[strategy] = await runForStrategy(url, strategy, apiKey);
    } catch (err) {
      const message = err.quota ? quotaMessage : 'Google PageSpeed could not complete the audit.';
      result.error = message;
      if (!result[strategy]?.scores) result[strategy] = { strategy, error: message };
      if (err.quota) {
        waitMs = DAY;
        break;
      }
      waitMs = HOUR;
    }
  }

  const now = Date.now();
  result.checkedAt = new Date(now).toISOString();
  result.nextAttemptAt = new Date(now + waitMs).toISOString();
  result.configured = STRATEGIES.some((strategy) => Boolean(result[strategy]?.scores));
  await savePageSpeed(result);
}

async function savePageSpeed(result) {
  try {
    writeRuntimeJson(CACHE, result);
  } catch (err) {
    console.error('[pagespeed] Could not save audit cache:', err.message);
  }
  if (isEphemeralRuntime()) await writeDurable(CACHE_KEY, result);
}
