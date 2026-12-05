# Bug #7 Release Notes

This branch is a prepared, non-production remediation. It is not merged into
`main`, and no Supabase migration or Vercel deployment has been performed.

## Included

- Installation-aware mobile device registration deduplication.
- Atomic outbox submission ownership shared by immediate `after()` dispatch and
  the five-minute cron fallback.
- Quarantine for ambiguous Expo submission outcomes.
- Stable, privacy-safe push telemetry and safer inbound webhook logging.
- Targeted migration `20261205000100_mobile_push_production_reconciliation.sql`.
- Regression coverage for immediate/cron overlap, webhook replay, leases,
  duplicate registrations, Expo outcomes, tenant scoping and client delivery.

## Validation

- Bug #7 push regression tests: 16/16 passed.
- Targeted migration rehearsal: passed.
- Migration SHA-256:
  `17bd7ca910c5eec7f48d53a0544e56461cc5128b7180cdfa1efa7cc67535ae7e`.
- `git diff --check`: passed.

## Known release blockers

- The critical booking release gate has four unrelated mixed-package failures
  on the replacement baseline: one missing `assertLegacyBookingChange` test
  double and three checkout-fixture failures involving the unfinished mixed
  checkout context.
- TypeScript and production-build validation for the final combined branch
  remain release gates to be run before any deployment decision.
- Production schema compatibility, migration application and runtime behavior
  have not been validated by mutation. Production remains unchanged.

The known mixed-package failures were not fixed here because they are outside
Bug #7 scope and the branch must not enable unfinished checkout behavior.
