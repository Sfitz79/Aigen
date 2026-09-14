import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { builderSystemsCsv } from '@/lib/ownerPortal';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const date = url.searchParams.get('date') || undefined;
    const result = builderSystemsCsv({ date });
    if (!result.ok) return NextResponse.json(result, { status: 400 });

    const filePath = path.join(process.cwd(), 'public', result.file.replace(/^\//, ''));
    let content = '';
    try {
      content = fs.readFileSync(filePath, 'utf8');
    } catch {
      content = 'date,name,complete_price_gbp,specs,image_url\r\n';
    }

    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${result.file.split('/').pop()}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}