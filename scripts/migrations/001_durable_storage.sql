-- aigen durable storage: the minimum that actually fixes the lost-state class.
--
-- Deliberately TWO tables. Every subsystem in this app keeps a JSON document
-- keyed by name (org, rd-scout, boss-inbox drafts, schedule, workforce,
-- outreach...). That is a key/value workload. Modelling it as 40 relational
-- tables would mean 40 tables with no code behind them, and the workflow that
-- genuinely needs rows (quotations, orders, invoices) does not exist yet.
--
-- Idempotent: safe to run repeatedly.
--
--   app_state   the state documents themselves
--   app_events  append-only audit trail, so a change is attributable
--
-- Deliberately NO tenant/business_id column and NO RLS yet: aigen serves exactly
-- one business (PCTechGuy Online) and there is a single owner. Adding
-- multi-tenancy now would be structure with no second tenant to justify it.

CREATE TABLE IF NOT EXISTS app_state (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);

CREATE INDEX IF NOT EXISTS app_state_updated_at_idx ON app_state (updated_at DESC);

CREATE TABLE IF NOT EXISTS app_events (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  kind        text NOT NULL,
  actor       text NOT NULL DEFAULT 'system',
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS app_events_at_idx ON app_events (at DESC);
CREATE INDEX IF NOT EXISTS app_events_kind_idx ON app_events (kind, at DESC);

-- Everything aigen writes into public/ or docs/ at runtime is currently a
-- read-only-bundle EROFS waiting to happen. This function makes the safe
-- location explicit for anyone who needs to know where state belongs.
COMMENT ON TABLE app_state IS
  'Durable aigen application state. Replaces per-instance /tmp/aigen-local, which was wiped on every cold start and silently emptied the org chart, R&D scout and marketing draft queue. Keyed JSON documents by design - see src/lib/store.js.';
COMMENT ON TABLE app_events IS
  'Append-only audit trail for durable state changes.';