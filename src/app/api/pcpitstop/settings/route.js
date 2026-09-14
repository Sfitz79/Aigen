import { NextResponse } from 'next/server';
import { readState, writeState } from '@/lib/pcpitstop';
import { applyRuntimeSettings } from '@/lib/config';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const st = readState();
    if (body.autoApply !== undefined) {
      const mode = String(body.autoApply).toLowerCase();
      if (!['off', 'low', 'all'].includes(mode)) return NextResponse.json({ ok: false, error: 'autoApply must be off|low|all' }, { status: 400 });
      st.autoApply = mode;
    }
    writeState(st);
    if (body.pcpitstopUrl !== undefined || body.pcpitstopDir !== undefined) {
      applyRuntimeSettings({
        pcpitstopUrl: String(body.pcpitstopUrl || ''),
        pcpitstopDir: String(body.pcpitstopDir || ''),
      });
    }
    return NextResponse.json({ ok: true, state: st });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error.message || error) }, { status: 500 });
  }
}
