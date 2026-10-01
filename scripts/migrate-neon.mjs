#!/usr/bin/env node
/*
 * Apply scripts/migrations/*.sql to Neon.
 *
 * Reads DATABASE_URL from the environment (or --url). Refuses to run without an
 * explicit URL so it can never accidentally hit the wrong database, and prints
 * what it is about to touch BEFORE it touches it.
 *
 * Migrations are idempotent (CREATE TABLE IF NOT EXISTS), so re-running is safe.
 *
 * Usage:
 *   node scripts/migrate-neon.mjs --url "postgres://..."
 *   $env:DATABASE_URL="postgres://..."; node scripts/migrate-neon.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const argUrl = (() => {
  const i = process.argv.indexOf('--url');
  return i !== -1 ? process.argv[i + 1] : '';
})();
const url = (argUrl || process.env.DATABASE_URL || '').trim();

if (!url) {
  console.error('No database URL. Pass --url "postgres://..." or set DATABASE_URL.');
  process.exit(2);
}

// Show the target without leaking the password.
const safe = url.replace(/\/\/([^:]+):([^@]+)@/, '//$1:***@');
console.log(`target: ${safe}`);

const DIR = path.join(process.cwd(), 'scripts', 'migrations');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
if (!files.length) {
  console.error(`No .sql files in ${DIR}`);
  process.exit(2);
}

const { neon } = await import('@neondatabase/serverless');
const sql = neon(url);

/**
 * Neon's serverless driver rejects a multi-statement string
 * ("cannot insert multiple commands into a prepared statement"), so each
 * statement is applied on its own. Line comments are stripped first so a
 * semicolon inside a comment cannot split a statement in half.
 *
 * This is adequate because these migrations are plain DDL with no dollar-quoted
 * bodies and no semicolons inside string literals. If that ever changes, this
 * splitter must become a real parser rather than being quietly trusted.
 */
function splitStatements(sql) {
  const stripped = sql
    .split('\n')
    .filter((line) => !/^\s*--/.test(line))
    .join('\n');
  return stripped
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

for (const f of files) {
  const text = fs.readFileSync(path.join(DIR, f), 'utf8');
  const statements = splitStatements(text);
  process.stdout.write(`applying ${f} (${statements.length} statements) ... `);
  try {
    for (const stmt of statements) await sql.query(stmt);
    console.log('ok');
  } catch (err) {
    console.log('FAILED');
    console.error(`  ${err?.code || 'ERR'}: ${err?.message || err}`);
    process.exit(1);
  }
}

// Prove the schema exists rather than assuming the migration worked.
const tables = await sql`
  SELECT table_name FROM information_schema.tables
  WHERE table_schema = 'public' AND table_name IN ('app_state','app_events')
  ORDER BY table_name
`;
console.log(`verified tables: ${tables.map((t) => t.table_name).join(', ') || 'NONE'}`);

// A real round trip, not just "the DDL parsed".
const probeKey = '__migration_probe__';
await sql`INSERT INTO app_state (key, value) VALUES (${probeKey}, ${'{"ok":true}'}::jsonb)
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const back = await sql`SELECT value FROM app_state WHERE key = ${probeKey}`;
await sql`DELETE FROM app_state WHERE key = ${probeKey}`;
console.log(`round trip: ${JSON.stringify(back[0]?.value) === '{"ok":true}' ? 'VERIFIED' : 'MISMATCH'}`);

if (tables.length !== 2 || JSON.stringify(back[0]?.value) !== '{"ok":true}') {
  console.error('Schema verification FAILED - do not point the app at this database yet.');
  process.exit(1);
}
console.log('\nSchema is ready. Set DATABASE_URL on the Vercel project to activate it.');