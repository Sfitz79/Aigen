/*
 * Independent proof that aigen's state is really in Postgres.
 *
 * Everything else in this verification goes through the app. That is a weakness:
 * if the app is wrong about where it wrote, the app will happily confirm its own
 * mistake. So this script connects to the same Neon database the app is pointed
 * at, using pc-builder's connection settings, and reports what is actually there
 * - key names, document sizes and write timestamps only.
 *
 * READ-ONLY. No INSERT, no UPDATE, no DELETE. The password is read from the env
 * file inside this process and is never printed, logged or written anywhere.
 *
 * Usage: node scripts/inspect-neon-state.mjs [path-to-env-file]
 */
import fs from 'node:fs';

const envFile =
  process.argv[2] || 'C:/Users/simon/OneDrive/PCTECHGUY/pc-builder/.env.production.neon';

if (!fs.existsSync(envFile)) {
  console.error(`Env file not found: ${envFile}`);
  process.exit(2);
}

const raw = fs.readFileSync(envFile, 'utf8');
const get = (key) => {
  const m = raw.match(new RegExp(`^\\s*${key}\\s*=\\s*"?([^"\\r\\n]*)"?`, 'm'));
  return m ? m[1].trim() : '';
};

const user = get('DB_USERNAME');
const pass = get('DB_PASSWORD');
const host = get('DB_HOST'); // direct host: the pooled one fails with @neondatabase/serverless
const db = get('DB_DATABASE');

if (!user || !pass || !host || !db) {
  console.error('Could not read the Neon connection settings. Nothing was printed and nothing was changed.');
  process.exit(2);
}

const { neon } = await import('@neondatabase/serverless');
const sql = neon(`postgresql://${user}:${pass}@${host}:5432/${db}?sslmode=require`);

console.log(`Connected to ${host} / ${db} (read-only)\n`);

const docs = await sql`
  SELECT key,
         -- Cast needed: pg_size_pretty is overloaded and pg_column_size returns
         -- integer, so Postgres cannot choose an overload on its own. It refused
         -- with "function pg_size_pretty(integer) is not unique".
         pg_size_pretty(pg_column_size(value)::bigint)::text AS size,
         updated_at
  FROM app_state
  ORDER BY key
`;

console.log(`app_state: ${docs.length} document(s)`);
for (const d of docs) {
  console.log(`  ${String(d.key).padEnd(16)} ${String(d.size).padStart(10)}  ${new Date(d.updated_at).toISOString()}`);
}

// Shape only - never the values. The org and the pipeline can contain real
// personal data, and this script's job is to prove the documents exist and are
// the right shape, not to print customer details into a terminal.
console.log('\nShape of each document (keys only, no values):');
for (const d of docs) {
  const row = await sql`SELECT value FROM app_state WHERE key = ${d.key} LIMIT 1`;
  const v = row[0]?.value;
  const shape =
    Array.isArray(v) ? `array[${v.length}]`
    : v && typeof v === 'object'
      ? Object.keys(v).slice(0, 10).join(', ') + (Object.keys(v).length > 10 ? ', …' : '')
      : typeof v;
  console.log(`  ${String(d.key).padEnd(16)} ${shape}`);
}

// The timestamp column is `at`, not `created_at`. Guessing it cost a round trip -
// app_events is the one table here whose shape is not obvious from its name.
const events = await sql`SELECT count(*)::int AS n, max(at) AS newest FROM app_events`;
console.log(`\napp_events: ${events[0].n} row(s), newest ${events[0].newest || 'never'}`);

const probeRows = await sql`
  SELECT count(*)::int AS n FROM app_state
  WHERE key LIKE '__storage_probe__%' OR key LIKE 'verify__%'
`;
console.log(`leftover probe rows: ${probeRows[0].n} (expected 0)`);