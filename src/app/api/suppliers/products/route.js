import { NextResponse } from 'next/server';
import { readPrices } from '@/lib/suppliers';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ products: readPrices() });
}
