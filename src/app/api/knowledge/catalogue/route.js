import { NextResponse } from 'next/server';
import { refreshCatalogueKnowledge, readCatalogueKnowledge, catalogueKnowledgeContext } from '@/lib/catalogueKnowledge';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

/** Current live pricing/catalogue snapshot and the exact context injected into the Genie. */
export async function GET() {
  const snapshot = readCatalogueKnowledge();
  return NextResponse.json({
    ok: true,
    configured: !!snapshot,
    updatedAt: snapshot?.updatedAt || null,
    sources: snapshot?.sources || null,
    summary: snapshot?.summary || null,
    errors: snapshot?.errors || [],
    context: catalogueKnowledgeContext(),
    snapshot,
  });
}

/** Pull fresh data from PcBuilder and Shopify, then publish the snapshot. */
export async function POST() {
  try {
    const result = await refreshCatalogueKnowledge();
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error).slice(0, 700) }, { status: 500 });
  }
}
