import { NextResponse } from 'next/server';
import { runRdScout, readRdScout, implementFinding, ceoReviewFindings, primeScout, flushScout } from '@/lib/rdScout';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// Both branches below call an LLM (scout, CEO review, or implementFinding's patch
// generation and verification), so this route is one of the slowest in the app and
// needs the same maxDuration its siblings already declare.
export const maxDuration = 300;

export async function GET() {
  await primeScout();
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
    ceoGuidance: f.ceoGuidance || null,
    ceoSignedOffAt: f.ceoSignedOffAt || null,
    revisedAction: f.revisedAction || null,
    implementedAt: f.implementedAt || null,
    assignedAgent: f.assignedAgent || null,
    managerGuidance: f.managerGuidance || null,
    implementation: f.implementation || null,
  }));
  return NextResponse.json({
    ok: true,
    updatedAt: st.updatedAt || null,
    lastCeoReviewAt: st.lastCeoReviewAt || null,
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
    // Load the durable scout state before anything reads it. No-op without
    // DATABASE_URL.
    await primeScout();
    if (body.action === 'review') {
      const review = await ceoReviewFindings({ limit: Number(body.limit) || 24 });
      await flushScout();
      const st = readRdScout();
      return NextResponse.json({
        ok: review.status !== 'error',
        ...review,
        updatedAt: st.updatedAt,
        total: (st.findings || []).length,
        implementedCount: (st.findings || []).filter((f) => f.status === 'implemented').length,
      });
    }
    if (body.action === 'implement' || body.id) {
      const result = await implementFinding(body.id, { guidance: body.guidance });
      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error || 'Failed to implement finding' }, { status: 400 });
      }
      await flushScout();
      const st = readRdScout();
      return NextResponse.json({
        ok: true,
        ...result,
        updatedAt: st.updatedAt,
        total: (st.findings || []).length,
        implementedCount: (st.findings || []).filter((f) => f.status === 'implemented').length,
      });
    }
    if (body.action === 'resubmit' && body.id) {
      await primeScout();
      const st = readRdScout();
      const findings = st.findings || [];
      const idx = findings.findIndex((f) => String(f.id) === String(body.id));
      if (idx === -1) {
        return NextResponse.json({ ok: false, error: 'Finding not found' }, { status: 404 });
      }
      if (findings[idx].status !== 'revise') {
        return NextResponse.json({ ok: false, error: 'Finding is not in revise lane' }, { status: 400 });
      }
      findings[idx].status = 'suggested';
      findings[idx].ceoGuidance = findings[idx].ceoGuidance || '';
      findings[idx].revisedAction = null;
      st.findings = findings;
      writeState(st);
      writeMarkdown(st);
      await flushScout();
      const updatedSt = readRdScout();
      return NextResponse.json({
        ok: true,
        updatedAt: updatedSt.updatedAt,
        total: (updatedSt.findings || []).length,
        note: 'Finding resubmitted to CEO review lane.',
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