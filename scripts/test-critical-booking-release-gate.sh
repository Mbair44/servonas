#!/usr/bin/env bash
set -euo pipefail

# Phase 1 release gate. This gate is intentionally isolated from production:
# database coverage uses the disposable PostgreSQL harness and application
# coverage uses deterministic source-level/unit fixtures.
root_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root_dir"

echo "[booking-gate] role-aware setup/RLS/RPC harness"
bash scripts/test-rental-setup-authorization.sh

echo "[booking-gate] tenant-scoped booking transaction harness"
bash scripts/test-assisted-rental-booking-v2.sh

echo "[booking-gate] manual/public/mobile booking regression tests"
pnpm dlx tsx@4.19.3 --test \
  tests/criticalBookingReleaseGate.test.ts \
  tests/assistedRentalItems.test.ts \
  tests/assistedRentalPaymentTotal.test.ts \
  tests/bookingTax.test.ts \
  tests/directRentalCheckout.test.ts \
  tests/mobileRentalPreview.test.ts \
  tests/rentalPackageAvailability.test.ts

echo "[booking-gate] PASS"
