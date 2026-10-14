import { NextResponse } from 'next/server';
import { readInbox, openDrafts, approveDraft, reopenDraft, dismissDraft, updateDraftMedia, updateDraftText, updateDraftPlatforms, primeInbox, flushInbox } from '@/lib/bossInbox';
import { primeSchedule, flushSchedule, readSchedule, writeSchedule, runDue } from '@/lib/schedule';
import { requireAuth } from '@/lib/apiUtils';
import { isDurable } from '@/lib/store';
import { createSignedMediaUrl } from '@/lib/mediaLinks';
import { isSignedPrivateMediaUrl } from '@/lib/mediaUrl';

export const dynamic = 'force-dynamic';

async function storedBlobUrl(url) {
  if (!url || !String(url).includes('/api/public/upload-media')) return '';
  if (!(await isSignedPrivateMediaUrl(url))) {
    throw new Error('The uploaded media link is invalid or has expired. Upload the file again before attaching it.');
  }
  return new URL(url).searchParams.get('p') || '';
}

async function refreshDraftMedia(url, blobUrl, request) {
  if (!blobUrl) return url || '';
  const signed = await createSignedMediaUrl({
    pathname: blobUrl,
    origin: new URL(request.url).origin,
    route: '/api/public/upload-media',
    authPassword: process.env.AUTH_PASSWORD,
  });
  if (!signed.ok) throw new Error(signed.error);
  return signed.url;
}

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;
  await Promise.all([primeInbox(), primeSchedule()]);
  const list = readInbox().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return NextResponse.json({ drafts: list, open: openDrafts().length });
}

// PATCH { id, imageUrl?, videoUrl? }  — approve a draft with a Boss-selected image
// PATCH { id, imageUrl, immediate:true } — approve AND publish now (see runDue below)
// PATCH { id, attachOnly:true, imageUrl, videoUrl } — persist media without approving
// PATCH { id, message }               — edit a draft's message text
// PATCH { id, platforms: [] }         — edit a draft's target platforms
// DELETE { id }                       — dismiss a draft
export async function PATCH(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;
  const body = await request.json().catch(() => ({}));
  await Promise.all([primeInbox(), primeSchedule()]);
  try {
    if (body.attachOnly === true) {
      if (process.env.VERCEL === '1' && !isDurable()) {
        return NextResponse.json({ error: 'Draft media cannot be persisted on this deployment because durable database storage is not configured.' }, { status: 503 });
      }
      const imageBlobUrl = await storedBlobUrl(body.imageUrl);
      const videoBlobUrl = await storedBlobUrl(body.videoUrl);
      const updated = updateDraftMedia(body.id, { imageUrl: body.imageUrl, videoUrl: body.videoUrl, imageBlobUrl, videoBlobUrl });
      if (updated?.error) return NextResponse.json({ error: updated.error }, { status: 400 });
      const saved = await flushInbox();
      if (!saved.ok) {
        return NextResponse.json({ ok: false, error: `Media attachment was not durably saved: ${saved.error || 'storage failed'}` }, { status: 503 });
      }
      return NextResponse.json({ ok: true, draft: updated, drafts: readInbox(), durable: saved.ok });
    }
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
    let bossOverride = null;
    if (body.manualOverride !== undefined) {
      const reason = String(body.manualOverride?.reason || '').trim();
      if (body.manualOverride?.acknowledged !== true || !reason || reason.length > 300) {
        return NextResponse.json({ error: 'Manual override requires explicit acknowledgement and a reason.' }, { status: 400 });
      }
      bossOverride = { acknowledged: true, reason };
    }
    const draft = readInbox().find((d) => d.id === body.id);
    const imageUrl = await refreshDraftMedia(body.imageUrl ?? draft?.imageUrl, draft?.imageBlobUrl, request);
    const videoUrl = await refreshDraftMedia(body.videoUrl ?? draft?.videoUrl, draft?.videoBlobUrl, request);
    const entry = approveDraft(body.id, { imageUrl, videoUrl, immediate: body.immediate, bossOverride });
    if (!entry) {
      return NextResponse.json({ error: 'Draft not found or not awaiting approval.' }, { status: 404 });
    }

    // Approving a draft writes TWO stores: the inbox (status approved) and the
    // schedule (the real pending post). Flushing only the inbox is how a Boss gets
    // "approved, scheduled for 19:40" and then nothing publishes - the queue entry
    // existed only in the instance's /tmp.
    const [saved, queued] = await Promise.all([flushInbox(), flushSchedule()]);
    if (!saved.ok || !queued.ok) {
      const heldEntry = readSchedule().find((item) => item.id === entry.id);
      if (heldEntry) {
        heldEntry.status = 'error';
        heldEntry.error = 'Approval held because the inbox and schedule could not both be durably saved; review before retrying.';
        writeSchedule(readSchedule());
        await flushSchedule();
      }
      reopenDraft(body.id, 'Approval was not durably saved. The publish entry was held for review.');
      await flushInbox();
      return NextResponse.json({
        ok: false,
        error: 'Draft approval was not durably saved; no publish attempt was started.',
        persisted: { inbox: saved, schedule: queued },
      }, { status: 503 });
    }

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
      const gateReport = publish.platformResults?.find((r) => r.gateReport)?.gateReport || null;
      reopenDraft(body.id, reason, gateReport);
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
  const authError = await requireAuth(request);
  if (authError) return authError;
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id') || '';
  await primeInbox();
  const ok = dismissDraft(id);
  const saved = await flushInbox();
  return NextResponse.json({ ok, drafts: readInbox(), durable: saved.ok });
}