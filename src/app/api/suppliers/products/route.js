import { NextResponse } from 'next/server';
import { readPrices } from '@/lib/suppliers';

export const dynamic = 'force-dynamic';

/**
 * This route used to return the entire price table with no bound.
 *
 * Measured on production 2026-10-01: 17,628 products, 4,194,015 bytes,
 * uncompressed, ~5s. Vercel caps a serverless function RESPONSE at 4.5 MB, so
 * this was at 93% of a hard platform limit and growing on every supplier
 * refresh - one refresh past the cap and the route starts returning an
 * unexplained 500 that no amount of correct code prevents.
 *
 * The response is now bounded, and - importantly - the bound is ANNOUNCED.
 * Returning a partial list with no marker would be worse than the 500: the panel
 * uses this data to compare the same product across suppliers, so a silently
 * truncated list produces quietly wrong price comparisons. `truncated` and
 * `total` are part of the contract so a caller can never mistake a page for the
 * whole catalogue.
 *
 * Callers that need everything should filter by category or page with
 * ?offset= rather than raise the cap.
 */
const DEFAULT_LIMIT = 4000; // ~950 KB at the measured 238 B/product
const MAX_LIMIT = 8000; // hard ceiling, ~1.9 MB

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const category = (params.get('category') || '').trim().toLowerCase();
  const offset = Math.max(0, Number(params.get('offset') || 0) || 0);
  const requested = Number(params.get('limit') || DEFAULT_LIMIT) || DEFAULT_LIMIT;
  const limit = Math.min(Math.max(1, requested), MAX_LIMIT);

  const all = readPrices();
  const filtered = category
    ? all.filter((p) => String(p?.category || '').trim().toLowerCase() === category)
    : all;

  const page = filtered.slice(offset, offset + limit);
  const truncated = offset + page.length < filtered.length;

  return NextResponse.json({
    products: page,
    total: filtered.length,
    returned: page.length,
    offset,
    limit,
    truncated,
    ...(truncated
      ? {
          note: `Showing ${page.length} of ${filtered.length} products. This route is bounded because an unbounded response exceeded Vercel's 4.5 MB function response limit. Narrow with ?category= or page with ?offset= to see the rest.`,
        }
      : {}),
  });
}
