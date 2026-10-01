import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { builderSystemsCsv } from '@/lib/ownerPortal';
import { writePath } from '@/lib/runtimeStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const date = url.searchParams.get('date') || undefined;
    const result = builderSystemsCsv({ date });
    if (!result.ok) return NextResponse.json(result, { status: 400 });

    // Read from the SAME writable location the export wrote to.
    //
    // This used to read path.join(process.cwd(), 'public', result.file...), but
    // builderSystemsCsv writes through writePath(), which on Vercel is /tmp. So
    // the read always missed, the catch swallowed it, and the response was a
    // bare header line - HTTP 200, text/csv, correct Content-Disposition, and
    // ZERO rows. The most dangerous kind of bug: it looked completely healthy.
    const datePart = date || new Date().toISOString().slice(0, 10);
    const fileName = `builder-systems-${datePart}.csv`;

    const candidates = [
      writePath('public', 'portal', fileName),
      writePath('public', 'portal', 'builder-systems-latest.csv'),
      // Locally the first candidate IS the public path; this keeps a previously
      // exported dated file readable.
      path.join(process.cwd(), 'public', 'portal', fileName),
    ];

    let content = '';
    let readFrom = '';
    for (const candidate of candidates) {
      try {
        content = fs.readFileSync(candidate, 'utf8');
        readFrom = candidate;
        break;
      } catch { /* try the next candidate */ }
    }

    if (!content) {
      // Never return a plausible-looking empty file. Say what actually happened.
      return NextResponse.json(
        {
          ok: false,
          error: `The CSV was written but could not be read back from any expected location (${fileName}). Checked: ${candidates.join(', ')}`,
        },
        { status: 500 }
      );
    }

    const lines = content.trim() ? content.trim().split('\r\n').length : 0;
    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
        'X-PCTG-Rows': String(Math.max(0, lines - 1)),
        'X-PCTG-Source': readFrom,
      },
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}