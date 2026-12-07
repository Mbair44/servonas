# Ticket #74 — Mobile rental quote review RCA

## Root cause

The mobile rental wizard performed the authoritative quote request from the
assignment screen, but quote failures were stored in local state without being
rendered on that screen. The existing correction renders a retryable error at
the assignment-to-review boundary.

The backend also returned raw delivery/provider failures as an undifferentiated
service error. The quote route now normalizes known delivery failures to the
existing safe delivery message and preserves actionable tax configuration
messages. This does not create a quote, reserve inventory, calculate tax with a
fallback, alter deposits, or collect payment.

## Contract trace

1. The mobile client posts to `rental-quote-preview` with selected inventory,
   schedule, customer and verified delivery address.
2. The server authorizes the office workspace and validates the shared request
   schema.
3. Availability checks tenant inventory, shared resources, reservations, holds,
   blocked dates, booking hours and schedule constraints.
4. Delivery is geocoded and priced through the read-only delivery path.
5. Tenant tax settings and the configured automatic-tax provider are loaded;
   invalid or incomplete configuration remains a hard failure.
6. Catalog/date pricing, discounts, tax, total, deposit and balance are
   calculated by the canonical rental quote contract.

## Dependencies

This change is not blocked by ticket #8 or #99. Ticket #8 governs historical
booking-tax audit/reconciliation; it does not authorize a quote-time tax
fallback. Ticket #99 governs payment-ledger integrity; this flow stops before
payment and does not alter ledger behavior.

## Validation

Focused mobile quote, UI regression, tax configuration, delivery read-only and
rental quote tests cover the corrected behavior. Full release validation is
reported with the implementation handoff.
