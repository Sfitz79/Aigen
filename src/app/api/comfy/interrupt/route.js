import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${CONFIG.comfyUrl}/interrupt`, { method: 'POST', signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return NextResponse.json({ error: `ComfyUI returned ${res.status}` }, { status: 502 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: `ComfyUI unreachable: ${e.message}` }, { status: 502 });
  }
}
