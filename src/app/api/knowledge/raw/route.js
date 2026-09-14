import { NextResponse } from 'next/server';
import { readRaw } from '@/lib/knowledge';

export const dynamic = 'force-dynamic';

export async function GET() {
  const entries = readRaw();
  return NextResponse.json({ entries: entries.map((e) => ({ channel: e.channel, source: e.source, date: e.date, text: e.text })) });
}
