import fs from 'node:fs';
import path from 'node:path';

const CAL_FILE = path.join(process.cwd(), 'public', 'calendar', 'events.json');

export function readEvents() {
  try {
    const d = JSON.parse(fs.readFileSync(CAL_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(d)) return d;
  } catch {}
  return [];
}

export function writeEvents(events) {
  fs.mkdirSync(path.dirname(CAL_FILE), { recursive: true });
  fs.writeFileSync(CAL_FILE, JSON.stringify(events, null, 2), 'utf8');
}

export function upcomingEvents(days = 90) {
  const now = Date.now();
  const in90 = now + days * 86400000;
  return readEvents()
    .map((e) => ({ ...e, start: new Date(e.start).getTime(), end: e.end ? new Date(e.end).getTime() : new Date(e.start).getTime() }))
    .filter((e) => e.end >= now - 86400000)
    .map((e) => ({ ...e, daysUntil: Math.ceil((e.start - now) / 86400000) }))
    .sort((a, b) => a.start - b.start)
    .slice(0, 40);
}
