import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { readLeads, parseLeadRow } from '@/lib/leads';
import { readPublishedPosts } from '@/lib/publishedStore';
import { dataFile } from '@/lib/config';
import { buildHandoverHtml, handoverFilename } from '@/lib/clientHandover';

export const dynamic = 'force-dynamic';

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch { return fallback; }
}

export async function GET(request) {
  const url = new URL(request.url);
  const month = (url.searchParams.get('month') || '').trim() || new Date().toISOString().slice(0, 7);
  const workforce = readJson(dataFile('workforce.json'), {});
  const leads = readLeads();
  const published = readPublishedPosts();
  const parsedLeads = (leads.leads || []).map((line) => parseLeadRow(line));
  const html = buildHandoverHtml({
    leads: parsedLeads,
    published,
    workforceJobs: Object.values(workforce.jobs || {}),
    month,
  });
  return new NextResponse(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Disposition': `inline; filename="${handoverFilename(month)}"`,
      'Cache-Control': 'no-store',
    },
  });
}
