import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './config.js';

/**
 * Durable application state.
 *
 * THE PROBLEM THIS SOLVES, measured on production 2026-10-01.
 *
 * dataDir() resolves to /tmp/aigen-local on Vercel. /tmp is per-instance and is
 * wiped on a cold start, and .local is in .vercelignore so it never ships. Every
 * subsystem that kept state in a file therefore lost it, silently:
 *
 *   - /development rendered 0 departments and 0 members while the workforce jobs
 *     ran on the same page.
 *   - The R&D scout stored nothing while reporting ok:true.
 *   - The marketing draft queue is empty in production although 6 drafts exist
 *     locally with 2 still awaiting the Boss's image - which means mandate 15
 *     (draft-first, Boss-approves-before-publish) cannot function on the
 *     deployed app at all.
 *
 * Thirteen further modules write into public/ or docs/, which throws EROFS.
 *
 * THE FIX, deliberately minimal.
 *
 * Two tables, not forty. This app's state is a set of JSON documents keyed by
 * name (org, rd-scout, drafts, schedule, workforce...) - that is a key/value
 * workload wearing a database costume, and pretending otherwise is how you end
 * up maintaining 40 empty tables. So:
 *
 *   app_state   key, value jsonb, updated_at   - the state documents
 *   app_events  an append-only audit trail      - who changed what, when
 *
 * A schema designed for the workflow you actually run today can be added later,
 * in Postgres, when the workflow needs it. Adding it now would be 40 tables
 * with no code behind them.
 *
 * BEHAVIOUR IS UNCHANGED LOCALLY. With no DATABASE_URL, or off Vercel, every
 * call goes to the file in dataDir() exactly as before - same path, same
 * format. Local dev and self-hosted need no database and no configuration.
 *
 * FAIL CLOSED AND SAY SO. If Neon is configured but a write fails, this does NOT
 * silently fall back to a file: that is the exact failure this whole exercise
 * exists to kill. It throws a named error and the caller reports it, because a
 * quiet fallback means the feature looks fine and the data is gone.
 */

// Neon is only used when we are actually serverless AND have been given a
// connection string. Anything else means local dev, where files are correct.
const ON_SERVERLESS = process.env.VERCEL === '1';

let neonSql = null;
let neonInitError = null;
let neonInitialised = false;

function databaseUrl() {
  // DATABASE_URL is the name Neon/Vercel's integration injects. The pooled
  // variants are accepted so this also works against a manual Neon connection.
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    ''
  ).trim();
}

/** Is durable storage actually available right now? Used by /api/health/storage. */
export function storageMode() {
  const url = databaseUrl();
  if (!ON_SERVERLESS) return 'file';
  if (!url) return 'file-fallback-no-database-url';
  if (neonInitError) return 'neon-config-error';
  return 'neon';
}

export function isDurable() {
  return storageMode() === 'neon';
}

async function sql() {
  if (!neonInitialised) {
    neonInitialised = true;
    const url = databaseUrl();
    if (url) {
      try {
        const mod = await import('@neondatabase/serverless');
        neonSql = mod.neon(url);
      } catch (err) {
        neonInitError = `${err?.code || 'ERR'}: ${err?.message || err}`;
        console.warn(`[store] @neondatabase/serverless failed to load - ${neonInitError}`);
      }
    }
  }
  if (!neonSql) throw new Error(`[store] no database client: ${neonInitError || 'DATABASE_URL not set'}`);
  return neonSql;
}

function localPath(key) {
  // Keys come from our own code, never from a request, but normalise anyway so
  // a key can never escape dataDir().
  const safe = String(key).replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(dataDir(), 'db', `${safe}.json`);
}

/**
 * The last read failure, kept so a silent fallback cannot hide a broken store.
 *
 * readState() falls back to the local file when Neon cannot answer, which is the
 * right behaviour for availability but catastrophic for honesty: on
 * 2026-10-01 the health probe reported "wrote: true, readBack: null" and the
 * only way to tell a missing row from a failed query was to reproduce the query by
 * hand outside the app. This records the reason so /api/health/storage can report
 * it instead of the symptom.
 */
let lastReadFailure = null;

/**
 * Read a state document. Never throws: a missing key is a normal outcome and
 * callers have their own defaults for "no state yet".
 */
export async function readState(key) {
  if (isDurable()) {
    try {
      // Same explicit two-step shape as writeState, on purpose.
      // This used to read `await (await sql())\`...\``, which works when run
      // directly under Node but fails in the bundled server build with
      // "E(...) is not a function" - found by surfacing the swallowed error, not
      // by reading the code. Two steps, matching the call site that demonstrably
      // works, so the bundler cannot mis-bind the tagged template.
      const client = await sql();
      const rows = await client`SELECT value FROM app_state WHERE key = ${key} LIMIT 1`;
      if (rows.length && rows[0].value != null) {
        lastReadFailure = null;
        return rows[0].value;
      }
      // Zero rows or a null value. Recorded explicitly, because falling through
      // silently here is indistinguishable from the query having failed.
      lastReadFailure = {
        key,
        reason: rows.length ? 'row exists but value is null' : 'query returned 0 rows',
        at: new Date().toISOString(),
      };
    } catch (err) {
      lastReadFailure = {
        key,
        reason: `${err?.code || 'ERR'}: ${err?.message || err}`,
        at: new Date().toISOString(),
      };
      // Falling back here is SAFE and desirable: a read that cannot reach Neon
      // should still find the last known value rather than reporting empty.
      // Writes are the opposite - see writeState.
      console.warn(`[store] readState("${key}") from Neon failed (${lastReadFailure.reason}) - falling back to file`);
    }
  }
  try {
    const raw = fs.readFileSync(localPath(key), 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    // Wrapped so a file write and a Neon write are the same shape.
    if (parsed && typeof parsed === 'object' && parsed.__v !== undefined) return parsed.__v;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Write a state document. Returns { ok, backend, error }.
 *
 * When durable storage is configured this THROWS on failure rather than
 * degrading to a file, because a write that silently goes to a file that is
 * about to be deleted is precisely the bug class that made three features look
 * broken with no clue why. The caller is expected to surface it.
 */
export async function writeState(key, value) {
  if (isDurable()) {
    const client = await sql();
    try {
      await client`
        INSERT INTO app_state (key, value, updated_at)
        VALUES (${key}, ${JSON.stringify(value)}::jsonb, now())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
      `;
      return { ok: true, backend: 'neon' };
    } catch (err) {
      const message = `${err?.code || 'ERR'}: ${err?.message || err}`;
      console.error(`[store] writeState("${key}") to Neon FAILED - ${message}`);
      throw new Error(`Durable write of "${key}" failed and was NOT saved anywhere else: ${message}`);
    }
  }
  try {
    const p = localPath(key);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify({ __v: value, at: new Date().toISOString() }, null, 2), 'utf8');
    return { ok: true, backend: 'file' };
  } catch (err) {
    const message = `${err?.code || 'ERR'}: ${err?.message || err}`;
    console.error(`[store] writeState("${key}") to file failed - ${message}`);
    throw new Error(`writeState("${key}") failed: ${message}`);
  }
}

/** Append to the audit trail. Best effort: never breaks the operation it records. */
export async function recordEvent(kind, detail = {}, actor = 'system') {
  if (!isDurable()) return { ok: false, reason: 'durable storage not configured' };
  try {
    const client = await sql();
    await client`
      INSERT INTO app_events (kind, actor, detail)
      VALUES (${kind}, ${actor}, ${JSON.stringify(detail)}::jsonb)
    `;
    return { ok: true };
  } catch (err) {
    console.warn(`[store] recordEvent("${kind}") failed - ${err?.code || 'ERR'}: ${err?.message || err}`);
    return { ok: false, reason: String(err?.message || err) };
  }
}

/** Diagnostics for /api/health/storage. Read-only. */
export async function storageDiagnostics() {
  const mode = storageMode();
  const out = { mode, durable: mode === 'neon', checkedAt: new Date().toISOString() };
  // Surfaced so a silent fallback is visible rather than inferred.
  if (lastReadFailure) out.lastReadFailure = lastReadFailure;
  if (mode !== 'neon') {
    out.reason =
      mode === 'file'
        ? 'not serverless - local/self-hosted, file storage is correct'
        : 'serverless but DATABASE_URL is not set - state is going to ephemeral /tmp and WILL be lost on a cold start';
    return out;
  }
  try {
    const client = await sql();
    const rows = await client`SELECT count(*)::int AS n, max(updated_at) AS newest FROM app_state`;
    out.stateDocuments = rows[0]?.n ?? 0;
    out.newestWrite = rows[0]?.newest || null;
    // The audit trail is reported too, because it was documented as "who changed
    // what, when" while sitting at zero rows - a table that exists and is never
    // written to is a claim, not a control. A count of 0 is legitimate on a fresh
    // database, so this is reported rather than judged.
    try {
      const events = await client`SELECT count(*)::int AS n, max(at) AS newest FROM app_events`;
      out.eventRows = events[0]?.n ?? 0;
      out.newestEvent = events[0]?.newest || null;
    } catch (err) {
      out.eventRows = null;
      out.auditTrailError = String(err?.message || err).slice(0, 120);
    }
    const ok = await client`SELECT 1 AS ok`;
    out.queryable = ok.length === 1;
  } catch (err) {
    out.queryable = false;
    out.error = String(err?.message || err).slice(0, 200);
  }
  return out;
}

/**
 * Remove a state document entirely.
 *
 * Added because the verification scripts "cleaned up" by writing null, which
 * left the row in place holding JSON null - so a run that printed "cleaned up"
 * was a lie, and storageDiagnostics then reported a phantom state document.
 * Cleaning up has to actually delete.
 */
export async function deleteState(key) {
  if (!isDurable()) {
    try { fs.unlinkSync(localPath(key)); return { ok: true, backend: 'file' }; } catch { return { ok: true, backend: 'file', alreadyGone: true }; }
  }
  const client = await sql();
  await client`DELETE FROM app_state WHERE key = ${key}`;
  return { ok: true, backend: 'neon' };
}

/**
 * Delete audit rows of ONE kind.
 *
 * Only ever call this for synthetic kinds (the storage probe). Business events -
 * crm.lead-created, workforce.tick and the rest - are the reason the table exists
 * and are never deleted by anything in this codebase. There is no "delete all
 * events" function here on purpose.
 */
export async function deleteEventsByKind(kind) {
  if (!isDurable()) return { ok: false, reason: 'durable storage not configured', deleted: 0 };
  const client = await sql();
  const rows = await client`DELETE FROM app_events WHERE kind = ${kind} RETURNING id`;
  return { ok: true, deleted: rows.length };
}

/** All keys currently stored. Used by the migration and the diagnostics. */
export async function listKeys() {
  if (!isDurable()) return [];
  try {
    const rows = await (await sql())`SELECT key FROM app_state ORDER BY key`;
    return rows.map((r) => r.key);
  } catch {
    return [];
  }
}