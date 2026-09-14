import { NextResponse } from 'next/server';
import { googleStatus } from '@/lib/google';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ status: googleStatus() });
}
