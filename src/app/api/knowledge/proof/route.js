import { NextResponse } from 'next/server';
import { proofMarketing, brandProofContext, scoreBrandCompliance } from '@/lib/brandProof';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const content = String(body.content || '');
    if (!content.trim()) {
      return NextResponse.json({ ok: false, error: 'Content to proof is required.' }, { status: 400 });
    }
    const useLLM = body.useLLM !== false;
    const result = await proofMarketing({ content, useLLM, reference: brandProofContext() });
    const heuristic = scoreBrandCompliance(content);
    return NextResponse.json({
      ok: true,
      content: content.slice(0, 4000),
      score: result.score,
      passed: result.passed,
      method: result.method,
      issues: (result.issues || []).slice(0, 8),
      recommendations: (result.recommendations || []).slice(0, 8),
      strengths: (result.strengths || []).slice(0, 8),
      heuristicScore: heuristic.score,
      heuristicChecks: heuristic.checks,
    });
  } catch (err) {
    return NextResponse.json({ ok: false, error: String(err?.message || err).slice(0, 300) }, { status: 500 });
  }
}