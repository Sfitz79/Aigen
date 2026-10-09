import fs from 'node:fs';
import path from 'node:path';
import { makeDurable } from './durable.js';
import { dataFile, ensureDir } from './config.js';

// ── Calendar ─────────────────────────────────────────────────────────────────
// The marketing calendar. Previously the only copy lived at
// public/calendar/events.json, which is READ-ONLY on Vercel — every write threw
// EROFS, and the catch was silent, so the Boss's campaign events vanished on the
// next cold start while the UI still showed the bundled (stale) list.
//
// Durable now, same discipline as brandKit: the bundled file is the SEED and the
// fallback, never the write target. readLocal must consult the bundled copy or a
// cold start would prime from an empty /tmp and return an empty calendar.
const BUNDLED_CAL_FILE = path.join(process.cwd(), 'public', 'calendar', 'events.json');
const CAL_FILE = dataFile('calendar-events.json');
ensureDir(path.dirname(CAL_FILE));

function readEventsFile(file) {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(d)) return d;
  } catch {}
  return null;
}

const calendarStore = makeDurable({
  key: 'calendar',
  readLocal: () => readEventsFile(CAL_FILE) || readEventsFile(BUNDLED_CAL_FILE) || [],
  writeLocal: (events) => {
    try {
      fs.writeFileSync(CAL_FILE, JSON.stringify(events, null, 2), 'utf8');
    } catch {
      /* surfaced by flush() via /api/health/storage */
    }
  },
  seed: () => [],
});

export const primeCalendar = () => calendarStore.prime();
export const flushCalendar = () => calendarStore.flush();

/** Drop the in-memory cache so the next prime() re-reads. Tests only - see resetSchedule. */
export const resetCalendar = () => calendarStore.reset();

export function readEvents() {
  const d = calendarStore.read();
  return Array.isArray(d) ? d : [];
}

export function writeEvents(events) {
  calendarStore.write(Array.isArray(events) ? events : []);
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
