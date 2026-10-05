import { NextResponse } from 'next/server';
import { readRaw, primeKnowledge } from '@/lib/knowledge';

export const dynamic = 'force-dynamic';

/**
 * Bounded for the same reason as /api/suppliers/products: this returned the
 * entire raw knowledge log unbounded. Measured on production 2026-10-01 at
 * 2,308,586 bytes - 51% of Vercel's 4.5 MB function response cap, and a 2.3 MB
 * payload pushed into a browser panel that only renders a list.
 *
 * The bound is announced rather than silent: a caller that receives fewer entries
 * than exist is told so via `truncated` and `total`, because a knowledge feed
 * that quietly omits entries reads as complete.
 */
const DEFAULT_LIMIT = 300;
const MAX_LIMIT = 2000;

export async function GET(request) {
  // Prime before reading, or this serves the bundled archive on a cold start -
  // a plausible, complete-looking list of the Boss's marketing history that is
  // not what he last added.
  await primeKnowledge();
  const params = new URL(request.url).searchParams;
  const requested = Number(params.get('limit') || DEFAULT_LIMIT) || DEFAULT_LIMIT;
  const limit = Math.min(Math.max(1, requested), MAX_LIMIT);
  const channel = (params.get('channel') || '').trim().toLowerCase();

  const all = readRaw();
  const filtered = channel
    ? all.filter((e) => String(e?.channel || '').trim().toLowerCase() === channel)
    : all;

  const entries = filtered.slice(0, limit);
  const truncated = entries.length < filtered.length;

  return NextResponse.json({
    entries: entries.map((e) => ({ channel: e.channel, source: e.source, date: e.date, text: e.text })),
    total: filtered.length,
    returned: entries.length,
    limit,
    truncated,
    ...(truncated
      ? {
          note: `Showing the ${entries.length} most recent of ${filtered.length} entries. Narrow with ?channel= or raise ?limit= (max ${MAX_LIMIT}) for more.`,
        }
      : {}),
  });
}
