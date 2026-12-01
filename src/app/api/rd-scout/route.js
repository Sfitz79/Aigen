import { NextResponse } from 'next/server';
import { runRdScout, readRdScout, implementFinding, ceoReviewFindings, primeScout, flushScout, resubmitFinding, rejectFinding } from '@/lib/rdScout';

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
    // ORDER MATTERS. The implement branch used to test `body.action === 'implement'
    // || body.id`, and it ran BEFORE resubmit - so every resubmit request (which
    // always carries an id) was captured by implementFinding and answered 400 with
    // the "that finding is in the revise lane" refusal. The revise lane therefore had
    // no working exit at all. resubmit is matched FIRST now, and the implement
    // shorthand only applies when no action was named.
    if (body.action === 'resubmit' && body.id) {
      const result = await resubmitFinding(body.id);
      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error || 'Resubmit failed' }, { status: result.status || 400 });
      }
      const updatedSt = readRdScout();
      return NextResponse.json({
        ok: true,
        updatedAt: updatedSt.updatedAt,
        total: (updatedSt.findings || []).length,
        note: 'Finding resubmitted to CEO review lane.',
      });
    }
    if (body.action === 'reject' && body.id) {
      const result = await rejectFinding(body.id, { reason: body.reason || body.guidance || '' });
      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error || 'Reject failed' }, { status: result.status || 400 });
      }
      const updatedSt = readRdScout();
      return NextResponse.json({
        ok: true,
        updatedAt: updatedSt.updatedAt,
        total: (updatedSt.findings || []).length,
        note: 'Finding rejected.',
      });
    }
    if (body.action === 'implement' || (!body.action && body.id)) {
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