# Proposed PR — Production acceptance corrections for #127, #136 and #183

## Changes

- Restore authorized job detail/edit, financial reconciliation, billing boundaries and operational indicators.
- Provide a price-blind, create-only assisted booking path for authorized managers without financial access.
- Restrict financial notifications at the database boundary and distinguish historical attempts from uncertain operations.
- Reuse selected #1252 editor, native and confirmation functionality. Retain rollout gates and disabled reminder delivery.

## Migration order

1. 20261227050000_acceptance_operational_payment.sql
2. 20261227050100_jira136_updated_confirmation_outbox.sql
3. 20261227050200_acceptance_notification_visibility.sql

Apply only after the already deployed security migrations. Do not run the original #1252 outbox migration as well. Verify schema before application activation. Preserve audit and outbox data during rollback.

## Validation and limitations

138 affected tests passed, including loopback HTTP. Web/mobile TypeScript passed. The limited disposable reconstruction passed the new SQL and synthetic checks. The full historical reconstruction requires legacy production objects absent from the fixture. Review the real migration sequence and permissions before release.

## Acceptance

- [ ] Matthew reviews financial scope and authorizes release separately.
- [ ] Muse verifies job edit, detail, assisted booking, restricted settings and notifications.
- [ ] Muse checks reconciliation, historical attempts, uncertain operations and authorization boundaries.
- [ ] Matthew completes outstanding device checks and separately approved controlled acceptance.
- [ ] Reconcile #1252 scope before any supersession. Keep all three tickets open.
