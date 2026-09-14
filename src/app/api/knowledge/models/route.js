import { NextResponse } from 'next/server';
import { refreshModelIntel, modelIntelStatus, ensureModelIntel, readModelIntel } from '@/lib/modelIntel';
import { startSelfImprovementLoop } from '@/lib/genieSelf';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET() {
  startSelfImprovementLoop();
  ensureModelIntel();
  const d = readModelIntel();
  return NextResponse.json({ ok: true, ...modelIntelStatus(), providers: [...new Set((d?.models || []).map((m) => m.provider))], models: (d?.models || []).map((m) => ({ id: m.id, org: m.org, tier: m.tier, context: m.context, modalities: m.modalities, abilities: m.abilities, bestFor: m.bestFor })) });
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const r = await refreshModelIntel({ online: body.online !== false, distill: body.distill !== false });
    return NextResponse.json(r);
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error.message || error) }, { status: 500 });
  }
}