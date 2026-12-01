import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/apiUtils';
import { simulateMuseMessenger } from '@/lib/museMessenger';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.text !== 'string' || !body.text.trim() || body.text.length > 2000) {
    return NextResponse.json({ error: 'Provide 1 to 2,000 characters of synthetic test text.' }, { status: 400 });
  }
  try {
    const result = await simulateMuseMessenger(body.text, { useConfiguredApi: body.useConfiguredApi === true });
    return NextResponse.json(result, { status: result.ok ? 200 : 503 });
  } catch {
    return NextResponse.json({ error: 'Muse simulation failed. Inspect local provider configuration.' }, { status: 503 });
  }
}
