import { NextResponse } from 'next/server';
import { flatParts, buildTotal, buildCsvRow, toCsv } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const build = await request.json().catch(() => null);
  if (!build || (!build.name && !build.id)) return NextResponse.json({ error: 'A build with a name or id is required.' }, { status: 400 });
  if (!build.name) build.name = `Custom Build ${String(build.id).slice(0, 8)}`;

  const parts = flatParts(build.selections);
  const total = buildTotal(parts);
  const row = buildCsvRow(build, parts, total);

  const csv = toCsv([row]);
  const sku = String(row[0] || build.id || 'pctg').toLowerCase();
  const filename = `${sku}-listing.csv`;
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
