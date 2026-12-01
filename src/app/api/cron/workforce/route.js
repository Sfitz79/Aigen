import { NextResponse } from 'next/server';
import { runWorkforceTick, readWorkforceState, isWorkforceBusy, primeWorkforce } from '@/lib/workforce.js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// Vercel's own cron expression is once-per-day on Hobby, and long external
// pings are unattended. A tick runs many jobs, so give it room but stay inside
// the 300s Hobby ceiling.
export const maxDuration = 300;

/**
 * Server-side scheduler for the workforce.
 *
 * WHY THIS EXISTS, measured 2026-10-01: the workforce was only ever triggered by
 * the Boss's own browser. `TopBar.js`, `WorkforcePanel.js`, `LogsPanel.js` and
 * `SocialPanel.js` all POST /api/workforce or /api/auto-pilot/tick. Close the tab
 * and the entire company stops - 22 jobs, every department, gone. That is the
 * opposite of "runs 24/7", and it is the single largest gap between how this app
 * is described and how it behaves.
 *
 * SAFE TO CALL FREQUENTLY. runWorkforceTick already skips any job whose interval
 * has not elapsed (`elapsed < dueMs -> continue`) and holds a `busy` flag, so an
 * external pinger hitting this every minute runs only what is actually due. That
 * matters because Vercel's own cron is limited.
 *
 * AUTHENTICATION, FAIL CLOSED. Vercel Cron automatically sends
 * `Authorization: Bearer $CRON_SECRET` when that variable exists, so one secret
 * serves both Vercel and any external pinger. If CRON_SECRET is unset this route
 * refuses every request rather than running the whole business unauthenticated -
 * an open "run any workforce job" endpoint on a public app is not a trade-off
 * worth making. Vercel cron requests are additionally identified by the
 * `x-vercel-cron` header, and are accepted without the secret ONLY because
 * Vercel strips that header from inbound public traffic.
 */
function authorised(request) {
  const secret = String(process.env.CRON_SECRET || '').trim();
  if (!secret) return { ok: false, reason: 'CRON_SECRET is not set, so this route refuses every request. Set it and redeploy.' };
  const header = request.headers.get('authorization') || '';
  const bearer = header.replace(/^Bearer\s+/i, '').trim();
  const supplied = bearer || String(request.headers.get('x-cron-secret') || '').trim();
  // Constant-time compare to avoid a timing side-channel on CRON_SECRET.
  let cronDiff = 0;
  const cronOk = supplied.length === secret.length && supplied.length > 0;
  if (cronOk) {
    for (let i = 0; i < secret.length; i++) {
      cronDiff |= secret.charCodeAt(i) ^ supplied.charCodeAt(i);
    }
  }
  if (cronOk && cronDiff === 0) return { ok: true, via: 'secret' };
  // Vercel Cron sets this itself; a client cannot spoof it through Vercel's edge.
  if (request.headers.get('x-vercel-cron')) return { ok: true, via: 'vercel-cron' };
  return { ok: false, reason: 'unauthorised' };
}

async function handle(request) {
  const auth = authorised(request);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.reason === 'unauthorised' ? 'Unauthorised.' : auth.reason },
      { status: auth.reason === 'unauthorised' ? 401 : 503 }
    );
  }

  const startedAt = Date.now();
  try {
    // Never force: a forced tick runs EVERY job regardless of its interval,
    // which is for the Boss's manual button and not for a scheduler.
    //
    // budgetMs leaves real headroom inside this function's 300s ceiling. Without
    // it the tick ran all 22 due jobs sequentially, was killed by the platform
    // before it could respond, and the caller saw a bare timeout - which is
    // exactly how the first GitHub heartbeat run failed and looked like a
    // network fault rather than "the job set cannot finish in one invocation".
    const budgetMs = Math.max(5000, Number(process.env.WORKFORCE_TICK_BUDGET_MS || 180000));
    const result = await runWorkforceTick({ force: false, budgetMs });
    // The tick primes and flushes itself, but readWorkforceState() below is a
    // synchronous read - priming here means the reported tickCount/lastTickAt are
    // the durable ones even if the tick returned early on the busy guard.
    await primeWorkforce();
    const st = readWorkforceState();

    const body = {
      ok: result?.ok !== false,
      triggeredBy: auth.via,
      busy: !!result?.busy,
      ranJobs: result?.ran || null,
      // What was due but not run, and why. Never silently dropped.
      deferred: result?.deferred || [],
      deferredNote: result?.deferredNote || null,
      budgetMs,
      finishedInMs: result?.finishedInMs ?? null,
      lastTickAt: st?.lastTickAt || null,
      tickCount: st?.tickCount ?? null,
      // Did this tick actually survive? Reported, never assumed: a tick whose
      // state only reached /tmp has to be visible as a tick that will be
      // forgotten, or the Boss has no way to tell it from one that stuck.
      persisted: result?.persisted ?? null,
      ...(result?.persisted === false ? { persistenceError: result?.persistenceError || 'durable write failed' } : {}),
      note: result?.busy
        ? 'A tick was already running, so this call did nothing. That is the busy guard working.'
        : 'Due jobs only. Jobs whose interval has not elapsed are skipped; jobs still due when the budget runs out are reported in `deferred`.',
      ...(result?.error ? { error: String(result.error).slice(0, 200) } : {}),
    };

    /*
     * SELF-PERPETUATING CHAIN.
     *
     * The constraint this works around, from Vercel's own docs: on the Hobby
     * plan cron runs ONCE PER DAY, and a sub-daily expression fails deployment
     * outright. So Vercel alone cannot drive a 24/7 workforce on this plan.
     *
     * The chain: each invocation, before responding, immediately re-invokes its
     * own URL. That single call does the next tick, which re-invokes again, and
     * so on - no browser, no external service, no interaction required. It is
     * bounded three ways so it cannot become a runaway:
     *   - DEPTH is passed along and decrements, so the chain has a hard length.
     *   - the wall-clock budget stops it before the 300s function limit.
     *   - each tick self-throttles, so a fast chain still only runs DUE jobs.
     * A frozen lambda kills the chain, which is expected; the once-a-day Vercel
     * cron is the seed that restarts it. The two mechanisms cover each other.
     */
    const chain = await continueChain(request, startedAt);

    return NextResponse.json({ ...body, chain });
  } catch (err) {
    return NextResponse.json({ ok: false, error: String(err?.message || err).slice(0, 300) }, { status: 500 });
  }
}

/**
 * Fire one more link of the chain and return a small receipt describing it.
 *
 * The re-invocation is AWAITED deliberately. An un-awaited fetch after the
 * response is returned gets killed when Vercel freezes the lambda, which would
 * make the chain silently unreliable - the worst possible failure mode for
 * something whose whole job is to keep running unattended.
 */
async function continueChain(request, startedAt) {
  if (String(process.env.AIGEN_SELF_CHAIN || '') !== '1') {
    return { enabled: false, why: 'AIGEN_SELF_CHAIN is not set to 1, so the chain is off. The once-a-day Vercel cron is still the heartbeat.' };
  }
  const depth = Math.max(0, Number(request.headers.get('x-aigen-chain-depth') || 1) - 1);
  const maxDepth = Math.max(0, Number(process.env.AIGEN_CHAIN_DEPTH || 3));
  // Stop well inside the 300s ceiling so the response still gets out.
  const budgetMs = Math.max(0, Number(process.env.AIGEN_CHAIN_BUDGET_MS || 150000) - (Date.now() - startedAt));

  if (depth <= 0) return { enabled: true, next: false, why: 'chain depth reached' };
  if (budgetMs <= 2000) return { enabled: true, next: false, why: 'wall-clock budget spent' };

  const self = process.env.AIGEN_PUBLIC_URL
    ? `${String(process.env.AIGEN_PUBLIC_URL).replace(/\/$/, '')}/api/cron/workforce`
    : `${new URL(request.url).origin}/api/cron/workforce`;

  try {
    const res = await fetch(self, {
      method: 'GET',
      headers: {
        authorization: request.headers.get('authorization') || '',
        'x-aigen-chain-depth': String(depth),
      },
      signal: AbortSignal.timeout(Math.min(budgetMs, 250000)),
    });
    const next = await res.json().catch(() => ({}));
    return { enabled: true, next: res.ok && next?.ok !== false, child: { ok: next?.ok, busy: next?.busy, ranJobs: next?.ranJobs ?? null, chain: next?.chain ?? null } };
  } catch (err) {
    // A failed link is reported, never swallowed: a chain that has quietly died
    // is the failure this whole mechanism exists to avoid.
    return { enabled: true, next: false, error: String(err?.message || err).slice(0, 160) };
  }
}

export const GET = handle;
export const POST = handle;