import { NextResponse } from 'next/server';
import { deleteAgent, readAgent, sanitizeAgentName, writeAgent } from '@/lib/agents';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  try {
    const { name: rawName } = await params;
    const name = sanitizeAgentName(rawName || '');
    if (!name) {
      return NextResponse.json({ ok: false, error: 'Invalid agent name.' }, { status: 400 });
    }
    const agent = readAgent(name);
    return NextResponse.json({ ok: true, agent: { id: agent.id, name: agent.name, file: agent.file, size: agent.size, updatedAt: agent.updatedAt, content: agent.content } });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 404 });
  }
}

export async function PUT(request, { params }) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const { name: rawName } = await params;
    const name = sanitizeAgentName(rawName || '');
    if (!name) {
      return NextResponse.json({ ok: false, error: 'Invalid agent name.' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const saved = writeAgent({ name, content: body?.content ?? (await readAgent(name).content) });
    return NextResponse.json({ ok: true, agent: { id: saved.id, name: saved.name, file: saved.file, size: saved.size, updatedAt: saved.updatedAt, content: saved.content } });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const { name: rawName } = await params;
    const name = sanitizeAgentName(rawName || '');
    if (!name) {
      return NextResponse.json({ ok: false, error: 'Invalid agent name.' }, { status: 400 });
    }

    // deleteAgent now returns { deleted, seeded, message }. Testing the object
    // for truthiness would ALWAYS pass, because every object is truthy - so a
    // delete that removed nothing used to report success. Branch on .deleted.
    const result = deleteAgent(name);

    if (!result.deleted) {
      const status = result.seeded ? 409 : 404;
      return NextResponse.json({ ok: false, error: result.message, seeded: result.seeded }, { status });
    }

    return NextResponse.json({ ok: true, deleted: name, message: result.message });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}
