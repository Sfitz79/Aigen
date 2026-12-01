import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { readSchedule, writeSchedule, primeSchedule, flushSchedule } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

// Only hand the client a media URL that still exists on disk. Scheduled posts
// often outlive the generated asset they were queued with, and a dead URL
// makes the Social panel fire 404s / show broken previews on every load.
function mediaStillOnDisk(url) {
  if (!url) return false;
  if (/^https?:/i.test(url)) return true;
  const rel = url.replace(/^\/+/, '').replace(/^\.\//, '');
  try {
    return fs.existsSync(path.join(process.cwd(), 'public', rel));
  } catch {
    return false;
  }
}

export async function GET() {
  await primeSchedule();
  const list = readSchedule().slice().sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor));
  for (const s of list) {
    if (s.imageUrl && !mediaStillOnDisk(s.imageUrl)) {
      s.imageUrl = '';
      if (!s.mediaError) s.mediaError = 'media file no longer on disk';
    }
    if (s.videoUrl && !mediaStillOnDisk(s.videoUrl)) {
      s.videoUrl = '';
      if (!s.mediaError) s.mediaError = 'media file no longer on disk';
    }
  }
  return NextResponse.json({ schedule: list });
}

export async function POST(request) {
  await primeSchedule();
  const body = await request.json().catch(() => ({}));
  const message = String(body.message || '').trim();
  const scheduledFor = String(body.scheduledFor || '');
  const platforms = Array.isArray(body.platforms) ? body.platforms : [];
  if (!message) return NextResponse.json({ error: 'Post content is required.' }, { status: 400 });
  if (!scheduledFor || Number.isNaN(new Date(scheduledFor).getTime())) return NextResponse.json({ error: 'Pick a date and time.' }, { status: 400 });
  if (platforms.length === 0) return NextResponse.json({ error: 'Choose at least one platform.' }, { status: 400 });

  const list = readSchedule();
  list.push({
    id: `sched-${Date.now()}`,
    message,
    imageUrl: String(body.imageUrl || ''),
    videoUrl: String(body.videoUrl || ''),
    catalogueProduct:body.catalogueProduct||null,
    productTagMode:['auto','required','off'].includes(body.productTagMode)?body.productTagMode:'auto',
    mediaError: '',
    platforms,
    scheduledFor,
    status: 'pending',
    createdAt: new Date().toISOString(),
    error: '',
    platformResults: null,
  });
  writeSchedule(list);
  // Await the durable write. A fire-and-forget flush on Vercel is not safe: the
  // lambda can freeze the instant the response is returned and kill the query,
  // and the Boss would be told the post is scheduled while it is not.
  const persisted = await flushSchedule();
  return NextResponse.json({ ok: true, schedule: list, persisted });
}

export async function DELETE(request) {
  await primeSchedule();
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  const list = readSchedule().filter((s) => s.id !== id);
  writeSchedule(list);
  const persisted = await flushSchedule();
  return NextResponse.json({ ok: true, schedule: list, persisted });
}

export async function PATCH(request) {
  const body = await request.json().catch(() => ({}));
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ error: 'Post id is required.' }, { status: 400 });
  await primeSchedule();
  const list = readSchedule();
  const idx = list.findIndex((s) => s.id === id);
  if (idx < 0) return NextResponse.json({ error: 'Scheduled post not found.' }, { status: 404 });
  const cur = list[idx];
  const next = { ...cur };
  if (body.message !== undefined) {
    const msg = String(body.message).trim();
    if (!msg) return NextResponse.json({ error: 'Post content is required.' }, { status: 400 });
    next.message = msg;
  }
  if (body.scheduledFor !== undefined) {
    if (!body.scheduledFor || Number.isNaN(new Date(body.scheduledFor).getTime())) return NextResponse.json({ error: 'Pick a date and time.' }, { status: 400 });
    next.scheduledFor = body.scheduledFor;
  }
  if (body.platforms !== undefined) {
    if (!Array.isArray(body.platforms) || body.platforms.length === 0) return NextResponse.json({ error: 'Choose at least one platform.' }, { status: 400 });
    next.platforms = body.platforms;
  }
  if (body.imageUrl !== undefined) next.imageUrl = String(body.imageUrl || '');
  if (body.videoUrl !== undefined) next.videoUrl = String(body.videoUrl || '');
  list[idx] = next;
  writeSchedule(list);
  const persisted = await flushSchedule();
  return NextResponse.json({ ok: true, schedule: list, persisted });
}
