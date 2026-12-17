# P0 inventory return safeguards

## Status

Local draft on `codex/p0-inventory-return-safeguards` in the isolated clone `/private/tmp/servonas-p0-inventory`. The clone is based on the same remote baseline as security PR [#1171](https://github.com/Mbair44/servonas/pull/1171). Inventory changes are uncommitted and have not been published or applied to production. The mobile sheet is unconnected and does not change job status. No billing or scheduling behavior was changed.

## Findings and design

Existing reservations are time-window records. The shared resource allocator and the separate themed-banner allocator exclude completed bookings and ordinarily stop counting after the scheduled window. Completing a booking or letting its window expire can therefore make equipment appear available without evidence of physical return. Existing #126 completion and checklist guards remain unchanged.

The draft keeps an administrative hold when a booking is newly completed or an already-started paid/confirmed booking is canceled, refunded or expired. Overdue active rentals also consume stock. A physical confirmation creates an immutable receipt with the active employee, server timestamp, request UUID and canonical resource/banner snapshot. It does not complete the job or change booking status. A missing or damaged report records quantities and retains the entire booking's custody hold. An owner, admin or manager must explicitly confirm a resolved exception with a note before release. Replayed requests return the same receipt; conflicting requests and second confirmations are rejected.

The existing resource and banner capacity functions count unreturned custody. Ledger write triggers enforce capacity for older writers as well. Reservation edits are rejected after any return evidence to preserve the snapshot. The resource lock remains transaction-scoped. No historical return evidence is synthesized.

## Migration

Apply `20261217050000_p0_rental_return_custody.sql` only after separate approval, after the security hotfix and a full disposable Supabase migration rehearsal. The migration adds two RLS-protected tables, scoped RPCs, hold and capacity triggers, and replaces the existing capacity functions. There is no historical backfill. Previously completed bookings without evidence are not automatically enrolled. Existing overdue paid/confirmed reservations are conservatively counted and may require operational review.

The application contract is `rental_return_context(business_id, job_id)` and `record_rental_return(business_id, job_id, request_id, fingerprint, outcome, items, resolution_note)`. Use named PostgreSQL parameters as defined in the migration. Context contains booking ID, manifest, fingerprint and existing evidence flags. Keep the same request UUID and payload on retry. A report never invokes job completion. An eventual completion coordinator must handle confirmation and completion atomically or recoverably, preserve existing guards and invoke billing exactly once after the separately approved financial work. The API contract and native sheet are prepared locally only. No mobile endpoint or completion action is activated.

## Validation

- `node --test tests/p0RentalReturn.test.mjs` passed against embedded PostgreSQL with a reduced synthetic schema. It covers overdue stock, direct oversell prevention, completed holds, anonymous and cross-tenant denial, assignment, exception retention, replay, duplicate confirmation, office resolution and immutable evidence.
- Root and mobile TypeScript checks passed using existing local dependency links. The mobile check uses `tsc --noEmit --incremental false -p apps/mobile/tsconfig.json`.
- `PG_BIN_DIR=/path/to/postgresql/bin bash scripts/test-p0-rental-return.sh` runs the same behavior against a disposable native cluster. Full Supabase migration and native inventory validation remain release gates.
- Security PR #1171 passed its embedded and native PostgreSQL authorization steps in [CI](https://github.com/Mbair44/servonas/actions/runs/50117092717). The general financial job still fails on unrelated booking tests and its missing legacy admin fixture.
- The dedicated [full-chain CI run](https://github.com/Mbair44/servonas/actions/runs/50117895461) passed at commit `4f43eda5`, including native PostgreSQL concurrency and the full disposable Supabase migration chain. This run covers the security PR, not the unpushed inventory migration.
- Native inventory execution on this host failed at initdb due to shared-memory limits. The embedded inventory test passed.

## Mobile preview

The PNGs in `docs/p0-inventory-preview` are browser-rendered design previews of the native-style component using example data. They are not iOS or Android simulator captures. The accompanying HTML makes the preview reproducible. The React Native component is `apps/mobile/components/verify-equipment-sheet.tsx`.

## Risks and decisions

- Historical completed rentals have no reliable return evidence. The migration leaves them unchanged. Existing overdue active bookings may reduce availability until verified.
- Exception resolution currently holds all resources, including returned undamaged units. A more granular release would require an additional approved custody model.
- Reservation changes after any evidence require a reviewed reconciliation path. This draft intentionally rejects them.
- Existing quote displays may show availability before the authoritative allocator rejects an overdue hold. Validate all booking and amendment paths against a full schema before release.
- Confirm whether office managers may resolve damaged equipment after repair and whether existing completed bookings require a separate reconciliation exercise.
- Native UI accessibility and device rendering still need iOS/Android verification. The screenshots are design previews.

## Release gates

Security PR #1171 uses version 20261217040000 after main's 20261217020000. This inventory candidate uses 20261217050000. Both are unapplied. GitHub validates the full chain using the existing normalization and disposable legacy fixture.

The native harness covers concurrent return replay and inventory allocation. Physical device acceptance remains required before activating the mobile sheet. No production SQL or customer charges are authorized.
