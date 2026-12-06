#!/usr/bin/env bash
set -euo pipefail

root_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root_dir"

echo "[booking-gate] tenant-scoped booking transaction harness"
bash scripts/test-assisted-rental-booking-v2.sh

echo "[booking-gate] financial, checkout, availability, and duplicate-prevention tests"
pnpm dlx tsx@4.19.3 --test \
  tests/assistedRentalItems.test.ts \
  tests/assistedRentalPaymentTotal.test.ts \
  tests/bookingTax.test.ts \
  tests/directRentalCheckout.test.ts \
  tests/mobileRentalPreview.test.ts \
  tests/rentalPackageAvailability.test.ts

echo "[booking-gate] PASS"
