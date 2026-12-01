import { NextResponse } from 'next/server';
import { readLeads, parseLeadRow } from '@/lib/leads';

export const dynamic = 'force-dynamic';

function csvCell(value) {
  let text = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET() {
  const headers = ['Name', 'Email', 'Source', 'Date Captured', 'Consent Flag'];
  const rows = readLeads().leads.map((line) => {
    const lead = parseLeadRow(line);
    return [lead.leadName, '', [lead.platform, lead.source].filter(Boolean).join(' / '), lead.date, 'false'];
  });
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  return new NextResponse(`\uFEFF${csv}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="pctg-leads-export.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
