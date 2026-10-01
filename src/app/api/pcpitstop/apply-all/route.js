import { NextResponse } from 'next/server';
import { autoApply } from '@/lib/pcpitstop';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  try {
    const body = await request.json().catch(() => ({}));
    const out = await autoApply({ force: !!body.force });
    return NextResponse.json(out);
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error.message || error) }, { status: 500 });
  }
}
