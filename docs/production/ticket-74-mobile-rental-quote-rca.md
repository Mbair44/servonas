# Ticket #74 — Mobile rental quote review RCA

## Root cause

The authoritative quote calculation and financial safeguards were already
correct. The mobile wizard retained quote failures at the assignment step but
did not provide a clear retryable presentation there, so TestFlight users saw
an opaque Review Quote failure. The current `origin/main` mobile candidate
already contains the #3-compatible retryable error presentation; this clean
branch does not duplicate or overwrite that mobile candidate.

The backend quote route also returned raw delivery/provider failures as an
undifferentiated service error. This release candidate normalizes known
delivery failures to the existing safe delivery message and preserves
actionable tax configuration errors.

## Safeguards preserved

Availability still validates tenant inventory, shared resources, reservations,
holds, blocked dates, booking hours and schedule constraints. Delivery remains
address-verified and read-only. Tax settings/provider failures remain hard
failures with no fallback. Catalog/date pricing, discounts, tax, total, deposit
and balance continue through the canonical rental quote contract.

## Dependencies and release integration

This change is not blocked by #8 or #99. #8 concerns historical tax audit and
reconciliation; #99 concerns payment-ledger integrity. The quote path does not
collect payment or alter ledger behavior.

The clean branch is based on `origin/main`, where the #3-compatible mobile
retryable presentation is already present. Combine this backend candidate with
the existing Build 10 OTA candidate for QA; do not republish or replace that
candidate from this branch.
