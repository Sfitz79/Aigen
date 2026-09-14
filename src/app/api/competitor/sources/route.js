import { NextResponse } from 'next/server';
import { readSources, writeSources } from '@/lib/competitor';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ sources: readSources() });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const type = ['facebook', 'rss', 'web'].includes(body.type) ? body.type : 'web';
  const name = String(body.name || '').trim();
  const ref = String(body.ref || '').trim();
  if (!name || !ref) return NextResponse.json({ error: 'A source name and reference are required.' }, { status: 400 });
  const sources = readSources();
  if (sources.some((s) => s.type === type && s.ref === ref)) return NextResponse.json({ error: 'That source is already being monitored.' }, { status: 400 });
  const id = `src-${Date.now()}`;
  sources.push({ id, name, type, ref });
  writeSources(sources);
  return NextResponse.json({ ok: true, sources });
}

export async function DELETE(request) {
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  const sources = readSources().filter((s) => s.id !== id);
  writeSources(sources);
  return NextResponse.json({ ok: true, sources });
}
