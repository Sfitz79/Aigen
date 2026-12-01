import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/apiUtils';
import { getBusinessSales } from '@/lib/businessSales';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(request) {
  const denied = await requireAuth(request);
  if (denied) return denied;
  return NextResponse.json({ ok: true, ...(await getBusinessSales()) }, { headers: { 'Cache-Control': 'private, no-store' } });
}
