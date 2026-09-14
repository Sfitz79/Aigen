import { NextResponse } from 'next/server';
import { readSuppliers, writeSuppliers } from '@/lib/suppliers';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ suppliers: readSuppliers() });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || '').trim();
  if (!name) return NextResponse.json({ error: 'A supplier name is required.' }, { status: 400 });
  const suppliers = readSuppliers();
  if (suppliers.some((s) => s.name.toLowerCase() === name.toLowerCase())) return NextResponse.json({ error: 'That supplier is already listed.' }, { status: 400 });
  suppliers.push({
    id: `sup-${Date.now()}`,
    name,
    type: body.type === 'distributor' ? 'distributor' : 'supplier',
    url: String(body.url || '').trim(),
    feedUrl: String(body.feedUrl || '').trim(),
    feedType: ['json', 'csv', 'rss'].includes(body.feedType) ? body.feedType : 'rss',
    notes: String(body.notes || '').trim(),
  });
  writeSuppliers(suppliers);
  return NextResponse.json({ ok: true, suppliers });
}

export async function DELETE(request) {
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  writeSuppliers(readSuppliers().filter((s) => s.id !== id));
  return NextResponse.json({ ok: true, suppliers: readSuppliers() });
}
