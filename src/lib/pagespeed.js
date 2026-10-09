import { CONFIG } from './config.js';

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
  const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`, {
    signal: AbortSignal.timeout(90000),
  });
  const data = await res.json();
  if (!res.ok || !data.lighthouseResult) {
    throw new Error(data.error?.message || data.error?.status || `PageSpeed HTTP ${res.status}`);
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

export async function getPageSpeed() {
  const url = CONFIG.pagespeedUrl || 'https://pctechguyonline.com';
  const apiKey = CONFIG.pagespeedApiKey || '';
  if (!/^https?:\/\//i.test(url)) throw new Error('PAGESPEED_URL must be a full URL (e.g. https://pctechguyonline.com).');
  const [mobile, desktop] = await Promise.all([
    runForStrategy(url, 'mobile', apiKey),
    runForStrategy(url, 'desktop', apiKey).catch((e) => ({ strategy: 'desktop', error: e.message })),
  ]);
  return { configured: true, url, strategy: 'unauthenticated', mobile, desktop };
}
