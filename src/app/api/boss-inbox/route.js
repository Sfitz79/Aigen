import { NextResponse } from 'next/server';
import { readInbox, openDrafts, approveDraft, reopenDraft, dismissDraft, queueDraft, updateDraftText, updateDraftPlatforms, allDrafts, primeInbox, flushInbox } from '@/lib/bossInbox';
import { primeSchedule, flushSchedule, readSchedule, runDue } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

export async function GET() {
  await Promise.all([primeInbox(), primeSchedule()]);
  const list = readInbox().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return NextResponse.json({ drafts: list, open: openDrafts().length });
}

// PATCH { id, imageUrl?, videoUrl? }  — approve a draft with a Boss-selected image
// PATCH { id, imageUrl, immediate:true } — approve AND publish now (see runDue below)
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
    const entry = approveDraft(body.id, { imageUrl: body.imageUrl, videoUrl: body.videoUrl, immediate: body.immediate });
    if (!entry) {
      return NextResponse.json({ error: 'Draft not found or not awaiting approval.' }, { status: 404 });
    }
    // Approving a draft writes TWO stores: the inbox (status approved) and the
    // schedule (the real pending post). Flushing only the inbox is how a Boss gets
    // "approved, scheduled for 19:40" and then nothing publishes - the queue entry
    // existed only in the instance's /tmp.
    const [saved, queued] = await Promise.all([flushInbox(), flushSchedule()]);

    // "Approve & auto-post" must ACTUALLY post, or the button is a lie. It runs
    // through schedule.runDue() rather than calling publishPost() directly, because
    // runDue() is the only place that owns the three things that decide whether a
    // post really went out: the media-exists check (never hand a platform a dead
    // file), the quality gate, and the honest published/partial/error status built
    // from the per-platform results. A second publish implementation in this route
    // would be free to disagree with the scheduler about what "published" means -
    // which is exactly the fabrication that was here before.
    let publish = null;
    const after = readSchedule().find((s) => s.id === entry.id) || entry;
    if (body.immediate) {
      try {
        await runDue();
        const fresh = readSchedule().find((s) => s.id === entry.id) || after;
        publish = {
          status: fresh.status || 'unknown',
          publishedAt: fresh.publishedAt || '',
          error: fresh.error || '',
          platformResults: Array.isArray(fresh.platformResults) ? fresh.platformResults : [],
        };
      } catch (err) {
        // The post IS queued and durable - it will be attempted by the next
        // auto-pilot tick. Say that plainly instead of claiming a failure that
        // would leave the Boss thinking the advert was dropped.
        publish = { status: 'queued', publishedAt: '', error: `Publish attempt did not run: ${String(err?.message || err)}`, platformResults: [] };
      }
    }

    const finalEntry = readSchedule().find((s) => s.id === entry.id) || after;
    // Nothing went out, so the Boss's job is NOT done: put the draft back in the
    // queue with the reason attached. 'partial' is deliberately excluded - if some
    // platforms took it, re-queueing would invite a double post.
    if (publish && publish.status === 'error') {
      const reason = publish.error || (publish.platformResults || []).map((r) => r.error).filter(Boolean).join(' · ');
      reopenDraft(body.id, reason);
      await flushInbox();
    }

    return NextResponse.json({
      ok: true,
      scheduled: finalEntry,
      publish,
      published: publish?.status === 'published',
      partial: publish?.status === 'partial',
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