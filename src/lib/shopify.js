const API_VERSION = '2026-07';
const SHOP_DOMAIN_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;

export class ShopifyConfigError extends Error {
  constructor(message, missing = []) {
    super(message);
    this.name = 'ShopifyConfigError';
    this.missing = missing;
  }
}

export class ShopifyApiError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ShopifyApiError';
  }
}

function shopifyConfig() {
  const domain = String(process.env.SHOPIFY_STORE_DOMAIN || '').trim().toLowerCase();
  const token = String(process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim();
  const missing = [];

  if (!domain) missing.push('SHOPIFY_STORE_DOMAIN');
  else if (!SHOP_DOMAIN_RE.test(domain)) {
    throw new ShopifyConfigError('SHOPIFY_STORE_DOMAIN must be a *.myshopify.com hostname.');
  }
  if (!token) missing.push('SHOPIFY_ADMIN_ACCESS_TOKEN');
  if (missing.length) {
    throw new ShopifyConfigError('Shopify is not configured on the server.', missing);
  }

  return { domain, token };
}

export function shopifyConfigurationStatus() {
  try {
    const { domain } = shopifyConfig();
    return { configured: true, domain };
  } catch (error) {
    if (error instanceof ShopifyConfigError) {
      return { configured: false, missing: error.missing, error: error.message };
    }
    throw error;
  }
}

async function adminGraphql(query, variables = {}) {
  const { domain, token } = shopifyConfig();
  let response;
  try {
    response = await fetch(`https://${domain}/admin/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': token,
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
  } catch (error) {
    throw new ShopifyApiError(`Shopify Admin API request failed: ${String(error?.message || error).slice(0, 180)}`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ShopifyApiError(`Shopify Admin API returned an unreadable response (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new ShopifyApiError(`Shopify rejected the credentials or required app permissions (HTTP ${response.status}).`);
    }
    throw new ShopifyApiError(`Shopify Admin API returned HTTP ${response.status}.`);
  }
  if (Array.isArray(payload.errors) && payload.errors.length) {
    throw new ShopifyApiError(payload.errors.map((item) => item.message).filter(Boolean).join('; ').slice(0, 500) || 'Shopify GraphQL request failed.');
  }
  if (!payload.data) throw new ShopifyApiError('Shopify Admin API response did not contain data.');
  return payload.data;
}

function throwUserErrors(errors, operation) {
  if (!Array.isArray(errors) || errors.length === 0) return;
  const messages = errors.map((item) => item.message).filter(Boolean);
  throw new Error(`${operation} failed: ${messages.join('; ') || 'Shopify rejected the request.'}`.slice(0, 700));
}

export async function getShopifyOverview() {
  const data = await adminGraphql(`query AigenShopifyOverview {
    shop {
      name
      myshopifyDomain
      currencyCode
    }
    products(first: 12, sortKey: UPDATED_AT, reverse: true) {
      nodes {
        id
        title
        handle
        status
        updatedAt
      }
    }
  }`);

  if (!data.shop || !Array.isArray(data.products?.nodes)) {
    throw new ShopifyApiError('Shopify Admin API returned an incomplete shop/product catalogue.');
  }
  return {
    shop: data.shop,
    products: data.products.nodes,
  };
}

const CREATE_PRODUCT = `mutation AigenCreateDraft($product: ProductCreateInput!) {
  productCreate(product: $product) {
    product {
      id
      title
      status
      variants(first: 1) {
        nodes { id }
      }
    }
    userErrors { field message }
  }
}`;

const UPDATE_VARIANT = `mutation AigenSetDraftVariant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
  productVariantsBulkUpdate(productId: $productId, variants: $variants) {
    product { id }
    productVariants { id price sku }
    userErrors { field message }
  }
}`;

const DELETE_PRODUCT = `mutation AigenDeleteUnpricedDraft($productId: ID!) {
  productDelete(input: { id: $productId }) {
    deletedProductId
    userErrors { field message }
  }
}`;

function cleanProductInput(input) {
  const title = String(input?.title || '').trim();
  const description = String(input?.description || '').trim();
  const sku = String(input?.sku || '').trim();
  const priceRaw = String(input?.price ?? '').trim();
  const price = Number(priceRaw);

  if (!title || title.length > 255) throw new Error('Enter a product title between 1 and 255 characters.');
  if (!description || description.length > 10000) throw new Error('Enter a product description between 1 and 10,000 characters.');
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(sku)) throw new Error('Enter a SKU using 1–100 letters, numbers, dots, underscores, or hyphens.');
  if (!Number.isFinite(price) || price <= 0 || price > 10000000) throw new Error('Enter a valid selling price greater than £0.');

  return { title, description, sku, price: price.toFixed(2) };
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]).replace(/\r?\n/g, '<br>');
}

export async function createShopifyDraft(input) {
  const { title, description, sku, price } = cleanProductInput(input);
  const created = await adminGraphql(CREATE_PRODUCT, {
    product: {
      title,
      descriptionHtml: `<p>${escapeHtml(description)}</p>`,
      status: 'DRAFT',
      vendor: 'PCTechGuyOnline',
    },
  });
  const result = created.productCreate;
  throwUserErrors(result?.userErrors, 'Product creation');

  const product = result?.product;
  const variantId = product?.variants?.nodes?.[0]?.id;
  if (!product?.id || !variantId) {
    if (product?.id) {
      try {
        const cleanup = await adminGraphql(DELETE_PRODUCT, { productId: product.id });
        throwUserErrors(cleanup.productDelete?.userErrors, 'Draft cleanup');
      } catch (error) {
        throw new ShopifyApiError(`Shopify created a draft without a default variant and cleanup failed: ${String(error?.message || error).slice(0, 300)} Draft ID ${product.id}; inspect before retrying.`);
      }
    }
    throw new ShopifyApiError('Shopify created a draft without a default variant; the draft was removed or no product was created.');
  }

  try {
    const updated = await adminGraphql(UPDATE_VARIANT, {
      productId: product.id,
      variants: [{
        id: variantId,
        price,
        inventoryItem: { sku },
      }],
    });
    throwUserErrors(updated.productVariantsBulkUpdate?.userErrors, 'Draft price/SKU update');
    if (updated.productVariantsBulkUpdate?.productVariants?.length !== 1) {
      throw new ShopifyApiError('Shopify did not confirm the draft variant price and SKU update.');
    }
  } catch (error) {
    try {
      const cleanup = await adminGraphql(DELETE_PRODUCT, { productId: product.id });
      throwUserErrors(cleanup.productDelete?.userErrors, 'Draft cleanup');
    } catch (cleanupError) {
      throw new Error(`${String(error?.message || error)} The unpriced draft may remain in Shopify (ID ${product.id}); inspect it before retrying. Cleanup failed: ${String(cleanupError?.message || cleanupError)}`.slice(0, 900));
    }
    throw error;
  }

  return { id: product.id, title: product.title, status: product.status };
}
