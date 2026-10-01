import { readState, writeState, isDurable } from './store.js';

/**
 * Durable state without rewriting every call site.
 *
 * The problem: this app reads and writes state through synchronous helpers
 * (readOrg/writeOrg, readInbox/writeInbox, rdScout's readState/writeState) and
 * there are 34 + 16 + 47 call sites respectively. Making them all `async` is the
 * textbook fix and also the highest-risk change available - it touches almost
 * every route in a production app that is otherwise working.
 *
 * The trick used here: keep the SYNCHRONOUS signature, and put the database
 * behind a cache.
 *
 *   read()   sync. Cache if primed, otherwise the existing local reader.
 *   prime()  async. Loads from Neon into the cache. Called once at the top of a
 *            route handler, so by the time any read() runs the database answer
 *            is already in memory.
 *   write()  sync. Updates the cache and the local file exactly as before, so
 *            existing behaviour is 100% preserved whether or not Neon is
 *            configured - and queues the durable write.
 *   flush()  async. Awaits the queued Neon writes.
 *
 * flush() MUST be awaited after a mutation. A fire-and-forget write on Vercel is
 * not safe: the lambda can freeze the moment the response is returned and kill
 * the in-flight query. So the contract is explicit rather than hopeful - call
 * prime() on the way in and flush() on the way out, two lines per route.
 *
 * If durable storage is not configured, prime() is a no-op and flush() resolves
 * immediately, so local dev and self-hosted need no database and no changes.
 *
 * The local file is still written even when Neon is active. That is deliberate:
 * it keeps a warm instance fast and means a Neon outage degrades to "running on
 * the last local copy" rather than to an empty app. It is NOT a substitute - the
 * local file is what gets wiped on a cold start - so flush() failures are logged
 * loudly and surfaced by /api/health/storage.
 */
export function makeDurable({ key, readLocal, writeLocal, seed = null }) {
  let cache;
  let primed = false;
  let pending = Promise.resolve();

  const fromCacheOrLocal = () => {
    if (cache !== undefined) return cache;
    const local = typeof readLocal === 'function' ? readLocal() : null;
    cache = local ?? (typeof seed === 'function' ? seed() : seed);
    return cache;
  };

  return {
    key,

    /** Load the durable copy into memory. Await once per request. */
    async prime() {
      if (primed) return fromCacheOrLocal();
      primed = true;
      if (!isDurable()) return fromCacheOrLocal();
      try {
        const remote = await readState(key);
        // A null remote means "never written". The local/seed value is then the
        // better answer, and is what the previous behaviour produced.
        cache = remote == null ? fromCacheOrLocal() : remote;
      } catch (err) {
        console.warn(`[durable:${key}] prime failed, using local/seed - ${err?.message || err}`);
        cache = fromCacheOrLocal();
      }
      return cache;
    },

    /** Synchronous read, same shape as the helper it replaces. */
    read() {
      return fromCacheOrLocal();
    },

    /** Synchronous write. Preserves existing behaviour, then queues the durable one. */
    write(value) {
      cache = value;
      if (typeof writeLocal === 'function') writeLocal(value);
      if (!isDurable()) return { ok: true, backend: 'file' };
      pending = pending
        .then(() => writeState(key, value))
        .catch((err) => {
          // Swallowed here ONLY because flush() is the place that reports it;
          // losing it here would hide the failure entirely.
          console.error(`[durable:${key}] queued write failed - ${err?.message || err}`);
          throw err;
        });
      return { ok: true, backend: 'neon+file', pending: true };
    },

    /**
     * Await the queued durable writes. Call after a mutation.
     * Returns { ok, backend, error } - never throws, so a storage failure cannot
     * turn a successful business operation into a 500.
     */
    async flush() {
      if (!isDurable()) return { ok: true, backend: 'file' };
      try {
        await pending;
        return { ok: true, backend: 'neon' };
      } catch (err) {
        return { ok: false, backend: 'neon', error: String(err?.message || err).slice(0, 200) };
      }
    },

    /** Drop the cache so the next prime() re-reads. Tests and resets only. */
    reset() {
      cache = undefined;
      primed = false;
      pending = Promise.resolve();
    },
  };
}