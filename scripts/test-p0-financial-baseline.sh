#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
base="${1:?Pass the current main commit SHA}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/base"
git archive "$base" | tar -x -C "$tmp/base"
ln -s "$PWD/node_modules" "$tmp/base/node_modules"
if [[ -d packages/shared/node_modules ]]; then
  ln -s "$PWD/packages/shared/node_modules" "$tmp/base/packages/shared/node_modules"
fi
files=(tests/criticalBookingReleaseGate.test.ts tests/assistedRentalItems.test.ts tests/assistedRentalPaymentTotal.test.ts tests/bookingTax.test.ts tests/directRentalCheckout.test.ts tests/mobileRentalPreview.test.ts tests/rentalPackageAvailability.test.ts)
run_gate() {
  local dir="$1" output="$2" status=0
  (cd "$dir" && node --import tsx --test --test-reporter=tap "${files[@]}") > "$output" 2>&1 || status=$?
  [[ "$status" == 0 || "$status" == 1 ]] || { echo "Unexpected test exit $status"; cat "$output"; return 1; }
  grep '^not ok' "$output" | sed -E 's/^not ok [0-9]+ - //' | sort > "$output.failures" || true
  if [[ "$status" == 1 && ! -s "$output.failures" ]]; then
    echo "Test runner failed without reporting a test failure"; cat "$output"; return 1
  fi
}
run_gate "$tmp/base" "$tmp/base.tap"
run_gate "$PWD" "$tmp/candidate.tap"
diff -u "$tmp/base.tap.failures" "$tmp/candidate.tap.failures"
echo 'PASS: financial gate failure names match main and candidate'
cat "$tmp/candidate.tap.failures"
