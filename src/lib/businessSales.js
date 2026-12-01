import { adminGraphql } from './shopify.js';

const TIMEZONE = 'Europe/London';
const FEEDS = [
  { source: 'pc-builder', env: 'PC_SALES_METRICS', id: 'paid-built-pcs', metric: 'paid-and-built-pcs', cadence: 'week', label: 'Paid and built PCs', target: 4, missing: 'Connect a complete paid-order and completed-build feed for PC Builder and Shopify.' },
  { source: 'optimizer', env: 'OPTIMIZER_SALES_METRICS', id: 'optimizer-sales', metric: 'paid-optimizer-purchases', cadence: 'day', label: 'PCTG Optimizer sales', target: 2, missing: 'Connect live paid Optimizer purchases, deduplicated by payment reference; demo and sandbox licences do not count.' },
  { source: 'crimsoncore', env: 'CRIMSON_SALES_METRICS', id: 'crimson-subscriptions', metric: 'new-active-subscriptions', cadence: 'week', label: 'CRM / CrimsonCore subscriptions', target: 1, missing: 'Connect confirmed new active recurring subscriptions. One-off purchases and enquiries do not prove a subscription.' },
];

export const SALES_ORDERS_QUERY = `query AigenSalesEvidence($after: String, $query: String!) {
  orders(first: 10, after: $after, query: $query, sortKey: UPDATED_AT) {
    nodes {
      id test cancelledAt displayFinancialStatus currencyCode
      transactions(first: 25) { kind status test processedAt amountSet { shopMoney { amount currencyCode } } }
      lineItems(first: 25) { nodes { quantity product { tags } } pageInfo { hasNextPage } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

function londonDate(value) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  return Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
}

function midnight(year, month, day) {
  const candidate = Date.UTC(year, month - 1, day);
  const offset = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, timeZoneName: 'shortOffset' }).formatToParts(candidate).find(p => p.type === 'timeZoneName').value;
  if (!['GMT', 'GMT+0', 'GMT+1'].includes(offset)) throw new Error('Unexpected London offset.');
  return new Date(candidate - (offset === 'GMT+1' ? 3600000 : 0)).toISOString();
}

export function salesPeriods(now = Date.now()) {
  const { year, month, day } = londonDate(now);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return { timezone: TIMEZONE, dayStart: midnight(year, month, day), weekStart: midnight(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()), end: new Date(now).toISOString() };
}

export function validateSalesFeed(data, spec, period, now) {
  if (data?.version !== 1 || data?.source !== spec.source || data?.metric !== spec.metric || data?.timezone !== TIMEZONE || data?.complete !== true) throw new Error('The source did not supply a complete verified metric.');
  const start = period[spec.cadence === 'day' ? 'dayStart' : 'weekStart'];
  const timestamp = Date.parse(data.asOf);
  if (data.periodStart !== start || !Number.isFinite(timestamp) || timestamp > now + 60000 || timestamp < now - 15 * 60000 || timestamp < Date.parse(start)) throw new Error('The source period or timestamp is stale or invalid.');
  if (!Number.isSafeInteger(data.count) || data.count < 0) throw new Error('The source count is invalid.');
  return { status: 'verified', current: data.count, asOf: data.asOf, reason: 'Verified complete source for this reporting period.' };
}

export function createBusinessSalesReader({ graphql = adminGraphql, fetchImpl = fetch, env = process.env, clock = Date.now, cacheMs = 120000 } = {}) {
  let cached = null;
  let pending = null;
  async function shopifyEvidence(period, now) {
    try {
      const scopes = await graphql('query AigenSalesPermissions { currentAppInstallation { accessScopes { handle } } }');
      if (!scopes?.currentAppInstallation?.accessScopes?.some(s => s.handle === 'read_orders' || s.handle === 'read_all_orders')) return { status: 'permission-required', current: null, reason: 'The Aigen Shopify app needs read_orders permission to read payment evidence.' };
      let after = null;
      let units = 0;
      let orders = 0;
      const cursors = new Set();
      const seenOrders = new Set();
      for (let page = 0; page < 40; page++) {
        const data = await graphql(SALES_ORDERS_QUERY, { after, query: `updated_at:>='${period.weekStart}' financial_status:paid test:false` });
        const result = data?.orders;
        if (!Array.isArray(result?.nodes) || typeof result?.pageInfo?.hasNextPage !== 'boolean') throw new Error('Incomplete order response.');
        for (const order of result.nodes) {
          if (typeof order.id !== 'string' || !order.id.startsWith('gid://shopify/Order/')) throw new Error('Missing order identity.');
          if (seenOrders.has(order.id)) continue;
          seenOrders.add(order.id);
          if (order.test !== false || order.cancelledAt || order.displayFinancialStatus !== 'PAID' || order.currencyCode !== 'GBP') continue;
          const tx = order.transactions;
          if (!Array.isArray(tx) || tx.length >= 25 || !Array.isArray(order.lineItems?.nodes) || order.lineItems.pageInfo?.hasNextPage !== false) throw new Error('Incomplete payment or line-item coverage.');
          if (tx.some(t => t.kind === 'REFUND' && t.status === 'SUCCESS')) continue;
          const paid = tx.filter(t => ['SALE', 'CAPTURE'].includes(t.kind) && t.status === 'SUCCESS' && t.test === false && t.amountSet?.shopMoney?.currencyCode === 'GBP' && Number.isFinite(Number(t.amountSet.shopMoney.amount)) && Number(t.amountSet.shopMoney.amount) > 0);
          // A fully paid order belongs to the period of its final successful payment,
          // rather than its creation date or an unrelated later administrative edit.
          const finalPayment = Math.max(...paid.map(t => Date.parse(t.processedAt)));
          if (!Number.isFinite(finalPayment) || finalPayment < Date.parse(period.weekStart) || finalPayment > now) continue;
          let pcUnits = 0;
          for (const line of order.lineItems.nodes) {
            const tags = line.product?.tags;
            if (!Array.isArray(tags) || !tags.some(tag => ['catalogue-81-range', 'current-vercel-range'].includes(tag))) continue;
            if (!Number.isSafeInteger(line.quantity) || line.quantity < 0) throw new Error('Invalid PC quantity.');
            pcUnits += line.quantity;
          }
          if (pcUnits) { units += pcUnits; orders++; }
        }
        if (!result.pageInfo.hasNextPage) return { status: 'partial', current: null, paidPcUnitsThisWeek: units, paidPcOrdersThisWeek: orders, asOf: new Date(now).toISOString(), reason: 'Shopify payment evidence only. Completed builds and direct PC Builder orders are not covered. Test, cancelled and refunded orders are excluded; Shopify access is limited to the app’s readable order history.' };
        after = result.pageInfo.endCursor;
        if (!after || cursors.has(after)) throw new Error('Order pagination did not advance.');
        cursors.add(after);
      }
      throw new Error('Order pagination limit reached.');
    } catch {
      return { status: 'unavailable', current: null, reason: 'Shopify payment evidence could not be verified. Check app permissions and service health; no zero has been inferred.' };
    }
  }
  async function feed(spec, period, now) {
    const url = env[spec.env + '_URL'];
    const token = env[spec.env + '_TOKEN'];
    if (!url || !token) return { status: 'not-connected', current: null, reason: spec.missing };
    try {
      const endpoint = new URL(url);
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || String(token).length < 32) throw new Error('Invalid feed configuration.');
      const response = await fetchImpl(endpoint, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Feed unavailable.');
      return validateSalesFeed(await response.json(), spec, period, now);
    } catch {
      // No endpoint, credentials, licence keys, payment IDs or customer data may
      // escape through provider errors in the authenticated aggregate report.
      return { status: 'unavailable', current: null, reason: 'The sales feed is unavailable, incomplete or stale. No zero has been inferred.' };
    }
  }
  async function collect(period, now) {
    const [shopify, ...results] = await Promise.all([shopifyEvidence(period, now), ...FEEDS.map(spec => feed(spec, period, now))]);
    const sources = { shopify };
    const targets = FEEDS.map((spec, index) => {
      const result = results[index]; sources[spec.source] = result;
      return { id: spec.id, label: spec.label, target: spec.target, cadence: spec.cadence, current: result.current, status: result.status, reason: result.reason, asOf: result.asOf || null };
    });
    return { asOf: new Date(now).toISOString(), period, targets, sources, complete: targets.every(t => t.status === 'verified'), notice: 'Missing, stale and incomplete feeds remain unmeasured. Only a verified complete feed can report zero or progress towards a sales target. Shopify paid orders alone do not prove a PC has been built.' };
  }
  return async function read({ force = false } = {}) {
    const now = clock();
    const period = salesPeriods(now);
    const key = JSON.stringify([period.dayStart, period.weekStart, ...FEEDS.flatMap(s => [env[s.env + '_URL'], env[s.env + '_TOKEN']])]);
    if (!force && cached?.key === key && now - cached.at < cacheMs) return structuredClone(cached.report);
    if (pending?.key === key) return structuredClone(await pending.promise);
    const promise = collect(period, now);
    pending = { key, promise };
    try { const report = await promise; cached = { key, at: now, report }; return structuredClone(report); }
    finally { if (pending?.promise === promise) pending = null; }
  };
}

export const getBusinessSales = createBusinessSalesReader();
