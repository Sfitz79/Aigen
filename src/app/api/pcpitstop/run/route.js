import { NextResponse } from 'next/server';
import { runProofing } from '@/lib/pcpitstop';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const out = await runProofing({ suggest: body.suggest !== false });
    return NextResponse.json(out);
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error.message || error) }, { status: 500 });
  }
}
