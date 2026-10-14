import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/apiUtils';
import {
  createShopifyDraft,
  getShopifyOverview,
  ShopifyApiError,
  ShopifyConfigError,
  shopifyConfigurationStatus,
} from '@/lib/shopify';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const status = shopifyConfigurationStatus();
  if (!status.configured) {
    return NextResponse.json({ ok: true, ...status });
  }

  try {
    const overview = await getShopifyOverview();
    return NextResponse.json({ ok: true, configured: true, ...overview });
  } catch (error) {
    return NextResponse.json(
      { ok: false, configured: true, error: String(error?.message || error).slice(0, 700) },
      { status: error instanceof ShopifyConfigError ? 503 : 502 },
    );
  }
}

export async function POST(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const status = shopifyConfigurationStatus();
  if (!status.configured) {
    return NextResponse.json({ ok: false, ...status }, { status: 503 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  try {
    const product = await createShopifyDraft(body);
    return NextResponse.json({ ok: true, product }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: String(error?.message || error).slice(0, 900) },
      { status: error instanceof ShopifyConfigError ? 503 : error instanceof ShopifyApiError ? 502 : 400 },
    );
  }
}
