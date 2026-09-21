import { NextResponse } from 'next/server';
import { runRdScout, readRdScout, implementFinding } from '@/lib/rdScout';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const st = readRdScout();
  const findings = (st.findings || []).slice(0, 30).map((f) => ({
    id: f.id,
    title: f.title,
    category: f.category,
    priority: f.priority,
    effort: f.effort,
    why: f.why,
    action: f.action,
    source: f.source,
    at: f.at,
    status: f.status || 'suggested',
    implementedAt: f.implementedAt || null,
    assignedAgent: f.assignedAgent || null,
    managerGuidance: f.managerGuidance || null,
    implementation: f.implementation || null,
  }));
  return NextResponse.json({
    ok: true,
    updatedAt: st.updatedAt || null,
    runCount: st.runCount || 0,
    lastAgenda: st.lastAgenda || null,
    lastQuery: st.lastQuery || null,
    implementedCount: (st.findings || []).filter((f) => f.status === 'implemented').length,
    findings,
    total: (st.findings || []).length,
  });
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    if (body.action === 'implement' || body.id) {
      const result = await implementFinding(body.id, { guidance: body.guidance });
      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error || 'Failed to implement finding' }, { status: 400 });
      }
      const st = readRdScout();
      return NextResponse.json({
        ok: true,
        ...result,
        updatedAt: st.updatedAt,
        total: (st.findings || []).length,
        implementedCount: (st.findings || []).filter((f) => f.status === 'implemented').length,
      });
    }

    const result = await runRdScout();
    const st = readRdScout();
    return NextResponse.json({
      ok: true,
      ...result,
      updatedAt: st.updatedAt,
      runCount: st.runCount,
      total: (st.findings || []).length,
      implementedCount: (st.findings || []).filter((f) => f.status === 'implemented').length,
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error).slice(0, 300) }, { status: 500 });
  }
}