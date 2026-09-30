import { NextResponse } from 'next/server';
import { llmProviderInfo, llmBreakerStatus } from '@/lib/llm';
import { CONFIG } from '@/lib/config';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Which LLM providers can this runtime actually reach, and why not the others?
 *
 * Written after a production outage that hid for days: Gemini hit its free-tier
 * quota, the only configured fallback was Ollama on the Boss's laptop, and
 * 127.0.0.1 inside a Vercel Function is the Function itself. Every AI route in
 * the product then returned an opaque 500, and the error text blamed a second
 * failure ("Ollama fallback also failed") rather than naming the real cause.
 *
 * This endpoint exists so that condition is visible before it costs a day.
 * Requires auth when auth is enabled, because it reports internal capability.
 */

const GATEWAY_PROBE_TIMEOUT_MS = 15000;

async function probeGateway() {
  if (!CONFIG.aiGatewayKey) return { checked: false, reason: 'AI_GATEWAY_API_KEY not set' };
  const t0 = Date.now();
  try {
    const res = await fetch(CONFIG.aiGatewayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${CONFIG.aiGatewayKey}` },
      body: JSON.stringify({
        model: CONFIG.aiGatewayModel,
        messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
        max_tokens: 16,
      }),
      signal: AbortSignal.timeout(GATEWAY_PROBE_TIMEOUT_MS),
    });
    return { checked: true, ok: res.ok, status: res.status, ms: Date.now() - t0 };
  } catch (err) {
    return { checked: true, ok: false, ms: Date.now() - t0, error: err?.name || 'Error' };
  }
}

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const info = llmProviderInfo();
  const gateway = await probeGateway();

  return NextResponse.json({
    ok: true,
    runtime: {
      isVercel: process.env.VERCEL === '1',
      region: process.env.VERCEL_REGION || null,
    },
    provider: info,
    breaker: llmBreakerStatus(),
    // The fallback chain decides whether a provider outage is an outage or a
    // non-event. Zero available alternates means the next 429 breaks the product.
    alternates: info.alternates || [],
    healthy: Boolean(info.configured) && (info.alternates || []).some((a) => a.available),
    gateway,
  });
}
