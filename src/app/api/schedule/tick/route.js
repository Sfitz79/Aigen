import { NextResponse } from 'next/server';
import { runDue, primeSchedule, flushSchedule } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

export async function POST() {
  /*
   * Prime BEFORE runDue(). This route was the worst instance of the unprimed-read
   * defect, because unlike the other four it does not merely misreport - it
   * DESTROYS.
   *
   * runDue() reads the queue with readSchedule() and, if anything is due, writes
   * it back. Unprimed, the read returns the BUNDLED copy in public/ - a real file,
   * so nothing throws - and the write then persists that copy to the database.
   * The Boss's actual queue is overwritten by whatever was committed to git, and
   * the endpoint answers `processed: N` as though the work were done.
   *
   * runDue() still flushes itself; this route flushes too because the flush is
   * the route's responsibility once it has primed, and because reporting `ok`
   * without the persistence outcome is how a lost queue becomes invisible.
   */
  await primeSchedule();
  const result = await runDue();
  const persisted = await flushSchedule();
  return NextResponse.json({ ok: true, ...result, persisted });
}