# Jira #144 / #153 local validation

The starting candidate was d4d83d48045ba0b615f1d1f1a584206b5db65. At review,
origin/main was f591e1f69aa873d4f00afe58427a9f0ff4c6bf6b. Its new migrations
and changed files do not collide with the candidate's migration version or
changed files. This was a static compatibility review, without a merge.

## Results

A disposable PGlite PostgreSQL 19 WASM database with a minimal synthetic
schema exercised the exact candidate migration and baseline allocator and
mapping functions extracted from repository migrations. All 17 behavioral,
10 policy/reconciliation and 2 payment-evidence/unlinked-job assertions passed.
The empty-schema and populated backfill migrations succeeded, and the
conflicting populated migration rolled back as expected. All six read-only
preflight statements ran on the synthetic schema. Function ACL checks passed
for the protected functions in this environment.

This is partial validation. Native PostgreSQL initialization failed with
shmget / no space left on device, and Docker was unavailable. PGlite has one
session and cannot validate concurrent transactions or advisory locking across
sessions. The synthetic schema is not a full migrated Supabase database and
does not reproduce all production triggers, grants or RLS. No production
queries were executed. Release recommendation is NO-GO until the native
multi-session fixture and full-schema rehearsal pass and the production
preflight is reviewed.

## Reproduction

Run the PGlite runner with @electric-sql/pglite installed in an isolated
location. Set PGLITE_MODULE_PATH to its dist/index.js if it is not installed
in the project. The runner does not connect to a server.

For native validation, use an empty, disposable, fully migrated local
Supabase database. Run the behavioral and policy SQL with psql and
ON_ERROR_STOP, then run scripts/jira144_153_generator_concurrent.sh with
JIRA144_DISPOSABLE_DATABASE_URL set to the explicit loopback URL. The
concurrency fixture commits synthetic rows. Destroy the database afterward.
Do not point these scripts at production. The read-only production preflight
is docs/jira144-153-generator-reconciliation.sql and must be reviewed
separately before any authorized production migration.
