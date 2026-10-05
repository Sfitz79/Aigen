import { NextResponse } from 'next/server';
import { readInbox, openDrafts, approveDraft, dismissDraft, queueDraft, updateDraftText, updateDraftPlatforms, allDrafts, primeInbox, flushInbox } from '@/lib/bossInbox';
import { primeSchedule, flushSchedule } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

export async function GET() {
  await Promise.all([primeInbox(), primeSchedule()]);
  const list = readInbox().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return NextResponse.json({ drafts: list, open: openDrafts().length });
}

// PATCH { id, imageUrl?, videoUrl? }  — approve a draft with a Boss-selected image
// PATCH { id, message }               — edit a draft's message text
// PATCH { id, platforms: [] }         — edit a draft's target platforms
// DELETE { id }                       — dismiss a draft
export async function PATCH(request) {
  const body = await request.json().catch(() => ({}));
  await Promise.all([primeInbox(), primeSchedule()]);
  try {
    if (typeof body.message === 'string') {
      const updated = updateDraftText(body.id, body.message);
      if (updated?.error) return NextResponse.json({ error: updated.error }, { status: 400 });
      const saved = await flushInbox();
      return NextResponse.json({ ok: true, draft: updated, drafts: readInbox(), durable: saved.ok });
    }
    if (Array.isArray(body.platforms)) {
      const updated = updateDraftPlatforms(body.id, body.platforms);
      if (updated?.error) return NextResponse.json({ error: updated.error }, { status: 400 });
      const saved = await flushInbox();
      return NextResponse.json({ ok: true, draft: updated, drafts: readInbox(), durable: saved.ok });
    }
    const entry = approveDraft(body.id, { imageUrl: body.imageUrl, videoUrl: body.videoUrl });
    if (!entry) {
      return NextResponse.json({ error: 'Draft not found or not awaiting approval.' }, { status: 404 });
    }
    // Approving a draft writes TWO stores: the inbox (status approved) and the
    // schedule (the real pending post). Flushing only the inbox is how a Boss gets
    // "approved, scheduled for 19:40" and then nothing publishes - the queue entry
    // existed only in the instance's /tmp.
    const [saved, queued] = await Promise.all([flushInbox(), flushSchedule()]);
    return NextResponse.json({
      ok: true,
      scheduled: entry,
      drafts: readInbox(),
      durable: saved.ok && queued.ok,
      persisted: { inbox: saved, schedule: queued },
    });
  } catch (err) {
    return NextResponse.json({ error: String(err?.message || err) }, { status: 400 });
  }
}

export async function DELETE(request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id') || '';
  await primeInbox();
  const ok = dismissDraft(id);
  const saved = await flushInbox();
  return NextResponse.json({ ok, drafts: readInbox(), durable: saved.ok });
}