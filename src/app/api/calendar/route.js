import { NextResponse } from 'next/server';
import { upcomingEvents, readEvents, writeEvents, primeCalendar, flushCalendar } from '@/lib/calendar';
import { generateText, extractJson } from '@/lib/llm';
import { brandContext, primeKnowledge } from '@/lib/knowledge';
import { createPostsAndSchedule } from '@/lib/genieTools';
import { primeSchedule, flushSchedule } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

export async function GET() {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  // Prime before reading: without this the read falls through to the bundled
  // events.json, so the Boss's saved calendar would be whatever was committed.
  await Promise.all([primeCalendar(), primeSchedule()]);
  const upcoming = upcomingEvents();
  return NextResponse.json({ upcoming, all: readEvents() });
}

const PLAN_TIMEOUT_MS = 120000;

function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

export async function POST(request) {
  // Prime the Brand Brain before reading it. Unprimed, readRaw()/readBrief()
  // answer from the bundled copy, so this route would quietly report committed
  // content as the Boss's live state.
  await primeKnowledge();
  await Promise.all([primeCalendar(), primeSchedule()]);
  const body = await request.json().catch(() => ({}));
  const event = body.eventId ? readEvents().find((e) => e.id === body.eventId) : null;
  const target = event || body.event;
  if (!target?.name) return NextResponse.json({ error: 'Pick an event to plan for.' }, { status: 400 });

  const system = `You are the marketing planner for pctechguyonline.com, a UK custom gaming PC builder.
Plan the ${target.name} (${target.type}) campaign. Reply with ONLY JSON:
{"angles":["2-3 campaign angles, specific to this event for a custom PC builder"],
"posts":["3 social post hooks (titles only, max 15 words each)"],
"email":["1 email subject + 1 key message line"],
"timeline":{"start":"what to do 2 weeks before","mid":"what to do 1 week before","during":"what to do during"}}` + brandContext();

  try {
    const text = await withTimeout(
      generateText({ system, prompt: `Event: ${target.name} (${target.type}). Note: ${target.note || ''}`, json: true, temperature: 0.7, maxTokens: 2048 }),
      PLAN_TIMEOUT_MS,
      'Planning took too long — the local AI model is busy. Try again in a moment.'
    );
    const parsed = extractJson(text);
    if (!parsed || !parsed.posts) throw new Error('The model returned an unexpected shape.');

    const scheduled = [];
    const drafted = [];
    let scheduledError = '';
    try {
      const ts = Number(target.start) || new Date(String(target.start)).getTime();
      const when = Number.isFinite(ts) && ts > 0 ? ts : Date.now() + 7 * 86400000;
      const startAt = new Date(when - 14 * 86400000).toISOString();
      const impl = await withTimeout(
        createPostsAndSchedule({
          topic: `${target.name} campaign${target.note ? ` — ${target.note}` : ''}`,
          count: 3,
          platforms: ['facebook', 'instagram'],
          media: 'image',
          startAt,
          spacingHours: 48,
        }),
        240000,
        'Auto-scheduling took too long — the build/scheduling pipeline is busy.'
      );
      scheduled.push(...(Array.isArray(impl.scheduled) ? impl.scheduled : []));
      drafted.push(...(Array.isArray(impl.drafts) ? impl.drafts : []));
    } catch (err) {
      scheduledError = String(err?.message || err);
    }

    const draftedCount = drafted.length;
    // createPostsAndSchedule() writes the publish queue, so this route mutates
    // the schedule even though it never touches the calendar itself. Prime before
    // and flush after, or the queued posts exist only in /tmp.
    const persisted = await flushSchedule();
    if (!persisted.ok) scheduledError = scheduledError || `Scheduled but not saved: ${persisted.error}`;
    return NextResponse.json({
      event: target.name,
      ...parsed,
      implemented: scheduled.length > 0 || draftedCount > 0,
      scheduled,
      scheduledError,
      persisted,
      drafted,
      note: scheduled.length
        ? `Campaign implemented: ${scheduled.length} on-brand posts are now queued in the scheduler, spaced 48h apart from ${new Date(scheduled[0].scheduledFor).toLocaleString('en-GB')} — they will auto-publish to Facebook + Instagram at their times.`
        : draftedCount
          ? `Campaign written: ${draftedCount} posts are in the Owner Portal → Marketing Drafts queue, waiting for your image + approval before anything publishes (no AI visuals are auto-posted).`
          : 'Plan ready but nothing was scheduled yet.',
    });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
