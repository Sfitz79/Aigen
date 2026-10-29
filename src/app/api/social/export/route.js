import { NextResponse } from 'next/server';
import { readPublishedPosts } from '@/lib/publishedStore';
import { buildSocialPipelineCsv, socialExportFilename } from '@/lib/socialExport';

export const dynamic = 'force-dynamic';

export async function GET() {
  const posts = readPublishedPosts();
  const csv = buildSocialPipelineCsv(posts);
  return new NextResponse(`\uFEFF${csv}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${socialExportFilename()}"`,
      'Cache-Control': 'no-store',
    },
  });
}
