import { NextResponse } from 'next/server';
import { runDue } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

export async function POST() {
  const result = await runDue();
  return NextResponse.json({ ok: true, ...result });
}
