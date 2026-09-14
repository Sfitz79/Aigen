import { NextResponse } from 'next/server';
import { readMarket } from '@/lib/market';

export const dynamic = 'force-dynamic';

export async function GET() {
  const m = readMarket();
  return NextResponse.json({
    sources: 3,
    items: (m.items || []).length,
    brief: m.brief || null,
    pulledAt: m.pulledAt || null,
  });
}
