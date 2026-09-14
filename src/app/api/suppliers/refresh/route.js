import { NextResponse } from 'next/server';
import { refreshAllPrices } from '@/lib/suppliers';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const out = await refreshAllPrices({ sources: body.sources || undefined });
  return NextResponse.json({ ok: true, ...out });
}
