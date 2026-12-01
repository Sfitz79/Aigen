import { NextResponse } from 'next/server';
import { readInsight, readInsights, generateLeadInsight } from '@/lib/leadInsights';
import { generateText } from '@/lib/llm';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const url = new URL(request.url);
  const date = (url.searchParams.get('date') || '').trim();
  if (date) {
    return NextResponse.json({ ok: true, insight: readInsight(date) });
  }
  const store = readInsights();
  const dates = Object.keys(store).sort().reverse();
  return NextResponse.json({ ok: true, latest: dates.length ? store[dates[0]] : null, dates });
}

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const body = await request.json().catch(() => ({}));
  const date = (body.date || '').trim() || new Date().toISOString().slice(0, 10);
  const leads = Array.isArray(body.leads) ? body.leads : null;
  const result = await generateLeadInsight({
    date,
    leads,
    callLlm: async (prompt) => {
      const out = await generateText({ system: '', prompt, temperature: 0.3, maxTokens: 200, task: 'lead-insights' });
      return typeof out === 'string' ? out : (out?.text || String(out));
    },
  });
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, insight: result.insight });
}
