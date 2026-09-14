import { NextResponse } from 'next/server';
import { listAgents, sanitizeAgentName, writeAgent } from '@/lib/agents';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET() {
  const agents = listAgents().map(({ id, name, file, size, updatedAt, content }) => ({ id, name, file, size, updatedAt, content }));
  return NextResponse.json({ ok: true, agents });
}

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const body = await request.json().catch(() => ({}));
    const name = sanitizeAgentName(body?.name || '');
    if (!name) {
      return NextResponse.json({ ok: false, error: 'A valid agent name is required.' }, { status: 400 });
    }

    const agent = listAgents().find((entry) => entry.name === name);
    if (agent) {
      return NextResponse.json({ ok: false, error: `Agent "${name}" already exists.` }, { status: 409 });
    }

    const saved = writeAgent({ name, content: body?.content || '' });
    return NextResponse.json({ ok: true, agent: { id: saved.id, name: saved.name, file: saved.file, size: saved.size, updatedAt: saved.updatedAt } }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}
