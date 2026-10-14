import assert from 'node:assert/strict';
import {
  createShopifyDraft,
  getShopifyOverview,
  shopifyConfigurationStatus,
} from '../src/lib/shopify.js';

const originalFetch = globalThis.fetch;
const originalDomain = process.env.SHOPIFY_STORE_DOMAIN;
const originalToken = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
const calls = [];

function setShopifyEnv(domain, token) {
  if (domain === undefined) delete process.env.SHOPIFY_STORE_DOMAIN;
  else process.env.SHOPIFY_STORE_DOMAIN = domain;
  if (token === undefined) delete process.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
  else process.env.SHOPIFY_ADMIN_ACCESS_TOKEN = token;
}

function reply(data, status = 200) {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

try {
  setShopifyEnv(undefined, undefined);
  assert.deepEqual(shopifyConfigurationStatus(), {
    configured: false,
    missing: ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_ADMIN_ACCESS_TOKEN'],
    error: 'Shopify is not configured on the server.',
  });

  setShopifyEnv('example.com', 'test-token');
  await assert.rejects(
    createShopifyDraft({ title: 'Test', description: 'Test', sku: 'SKU-1', price: '1' }),
    /SHOPIFY_STORE_DOMAIN must be a \*\.myshopify\.com hostname/,
  );

  setShopifyEnv('pctechguyonline-spaa01fg.myshopify.com', 'rotated-test-token');
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options, payload: JSON.parse(options.body) });
    if (calls.length === 1) {
      return reply({
        productCreate: {
          product: {
            id: 'gid://shopify/Product/123',
            title: 'Test PC',
            status: 'DRAFT',
            variants: { nodes: [{ id: 'gid://shopify/ProductVariant/456' }] },
          },
          userErrors: [],
        },
      });
    }
    return reply({
      productVariantsBulkUpdate: {
        product: { id: 'gid://shopify/Product/123' },
        productVariants: [{ id: 'gid://shopify/ProductVariant/456', price: '1299.99', sku: 'PCTG-TEST-1' }],
        userErrors: [],
      },
    });
  };

  const created = await createShopifyDraft({
    title: 'Test PC',
    description: 'Glass & <script>alert("x")</script>\nSecond line',
    sku: 'PCTG-TEST-1',
    price: '1299.99',
  });
  assert.deepEqual(created, {
    id: 'gid://shopify/Product/123',
    title: 'Test PC',
    status: 'DRAFT',
  });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ url }) => url === 'https://pctechguyonline-spaa01fg.myshopify.com/admin/api/2026-07/graphql.json'));
  assert.ok(calls.every(({ options }) => options.headers['X-Shopify-Access-Token'] === 'rotated-test-token'));
  assert.equal(calls[0].payload.variables.product.status, 'DRAFT');
  assert.equal(calls[0].payload.variables.product.descriptionHtml, '<p>Glass &amp; &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;<br>Second line</p>');
  assert.equal(calls[1].payload.variables.variants[0].price, '1299.99');
  assert.equal(calls[1].payload.variables.variants[0].inventoryItem.sku, 'PCTG-TEST-1');

  globalThis.fetch = async () => reply({
    shop: { name: 'PCTG Store', myshopifyDomain: 'pctechguyonline-spaa01fg.myshopify.com', currencyCode: 'GBP' },
    products: { nodes: [{ id: 'gid://shopify/Product/123', title: 'Test PC', handle: 'test-pc', status: 'DRAFT', updatedAt: '2026-10-14T00:00:00Z' }] },
  });
  const overview = await getShopifyOverview();
  assert.equal(overview.shop.currencyCode, 'GBP');
  assert.equal(overview.products.length, 1);

  globalThis.fetch = async () => reply({ shop: null, products: { nodes: [] } });
  await assert.rejects(getShopifyOverview(), /incomplete shop\/product catalogue/);

  calls.length = 0;
  globalThis.fetch = async (_url, options) => {
    const payload = JSON.parse(options.body);
    calls.push(payload);
    if (calls.length === 1) {
      return reply({
        productCreate: {
          product: {
            id: 'gid://shopify/Product/789',
            title: 'Another PC',
            status: 'DRAFT',
            variants: { nodes: [{ id: 'gid://shopify/ProductVariant/987' }] },
          },
          userErrors: [],
        },
      });
    }
    if (calls.length === 2) {
      return reply({
        productVariantsBulkUpdate: {
          product: null,
          productVariants: [],
          userErrors: [{ field: ['variants', '0', 'price'], message: 'Price rejected' }],
        },
      });
    }
    return reply({
      productDelete: {
        deletedProductId: 'gid://shopify/Product/789',
        userErrors: [],
      },
    });
  };
  await assert.rejects(
    createShopifyDraft({ title: 'Another PC', description: 'Spec', sku: 'PCTG-TEST-2', price: '999' }),
    /Draft price\/SKU update failed: Price rejected/,
  );
  assert.equal(calls.length, 3);
  assert.match(calls[2].query, /productDelete/);

  console.log('Shopify integration verification passed.');
} finally {
  globalThis.fetch = originalFetch;
  if (originalDomain === undefined) delete process.env.SHOPIFY_STORE_DOMAIN;
  else process.env.SHOPIFY_STORE_DOMAIN = originalDomain;
  if (originalToken === undefined) delete process.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
  else process.env.SHOPIFY_ADMIN_ACCESS_TOKEN = originalToken;
}
