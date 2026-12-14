# Jira #39 additive production package

This package contains only the two additive migrations introduced after the approved original eight-migration package. The original eight migration bodies and their ZIP are not included or modified.

## Execution order

1. Confirm the existing prerequisite schema and data constraints using `preflight.sql`; every returned check must be true.
2. Execute `combined.sql` once, with stop-on-error enabled. Both migration bodies run in one PostgreSQL transaction in timestamp order: `20261211000300`, then `20261211000400`.
3. Run `postflight.sql`; every returned check must be true.
4. Deploy application code only after successful postflight. Keep Release 2 financial commit, refund, and dispatch gates disabled.

## Existing prerequisites

The database must already contain the booking RPC and rental bundle tables, assisted booking columns, add-on catalog and line tables, and the booking amendment lifecycle/evidence tables and helper functions. Preflight also checks that existing amendment values remain valid under the expanded constraints. Production migration history was manually applied; establish prerequisites from live object definitions, never from filenames alone.

The RPCs added here are `SECURITY DEFINER` and executable only by `service_role`. The first delegates inventory locks and reservation conflict checks to the canonical `create_bundle_booking`/booking reservation functions. The second locks the booking and serializes idempotent proposal writes. Neither migration adds RLS policies or opens client execution privileges.

The second migration also corrects the pinned `search_path` of four already-installed amendment functions that call `digest()`. It preserves their function bodies, `SECURITY DEFINER` status and execution grants. Preflight requires pgcrypto's `digest(bytea,text)` in `public` or `extensions`; the migration fails closed for another namespace or an unexpected function definition. Postflight verifies the new search paths. This is a forward-only compatibility correction; no installed migration body is edited.
