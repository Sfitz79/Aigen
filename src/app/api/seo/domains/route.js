import { NextResponse } from 'next/server';
import { readJson, writeJson } from '@/lib/content';
import { domainFromRef } from '@/lib/seo';

export const dynamic = 'force-dynamic';

function readDomains() {
  const d = readJson('seo-domains.json', []);
  return Array.isArray(d) ? d : [];
}

export async function GET() {
  return NextResponse.json({ domains: readDomains() });
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const domain = domainFromRef(body.domain);
  if (!domain) return NextResponse.json({ error: 'A domain is required (e.g. overclockers.co.uk).' }, { status: 400 });
  const domains = readDomains();
  if (domains.includes(domain)) return NextResponse.json({ error: 'That domain is already being tracked.' }, { status: 400 });
  domains.push(domain);
  writeJson('seo-domains.json', domains);
  return NextResponse.json({ ok: true, domains });
}

export async function DELETE(request) {
  const url = new URL(request.url);
  const domain = domainFromRef(url.searchParams.get('domain') || '');
  writeJson('seo-domains.json', readDomains().filter((d) => d !== domain));
  return NextResponse.json({ ok: true, domains: readDomains() });
}
