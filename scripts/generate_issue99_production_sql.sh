#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 approved-targets.json output.sql" >&2
  exit 2
fi
input=$1
output=$2
[[ -f "$input" ]] || { echo "missing evidence JSON: $input" >&2; exit 1; }

count=$(jq 'length' "$input")
[[ "$count" == 8 ]] || { echo "expected exactly eight target records, found $count" >&2; exit 1; }
json=$(jq -c . "$input")
sql_json=${json//\'/\'\'}

cat > "$output" <<EOF
-- Generated from approved production evidence. Review all identifiers before execution.
-- This file is intentionally safe by default: it ends with ROLLBACK.
\set ON_ERROR_STOP on
create temporary table repair_targets (
  booking_number integer, business_id uuid, booking_id uuid, customer_id uuid,
  job_id uuid, total_cents bigint, paid_cents bigint, due_cents bigint,
  scheduled_for timestamptz, authorized_at timestamptz, booking_status text,
  paid_at timestamptz, reconciliation_status text, stripe_customer_id text,
  stripe_payment_method_id text, job_status text, webhook_id uuid,
  provider_account_id text, payment_intent_id text, checkout_session_id text,
  charge_id text, gross_cents bigint, processing_fee_cents bigint,
  platform_fee_cents bigint, net_cents bigint, provider_paid_at timestamptz
);
insert into repair_targets
select * from jsonb_to_recordset('$sql_json'::jsonb) as t(
  booking_number integer, business_id uuid, booking_id uuid, customer_id uuid,
  job_id uuid, total_cents bigint, paid_cents bigint, due_cents bigint,
  scheduled_for timestamptz, authorized_at timestamptz, booking_status text,
  paid_at timestamptz, reconciliation_status text, stripe_customer_id text,
  stripe_payment_method_id text, job_status text, webhook_id uuid,
  provider_account_id text, payment_intent_id text, checkout_session_id text,
  charge_id text, gross_cents bigint, processing_fee_cents bigint,
  platform_fee_cents bigint, net_cents bigint, provider_paid_at timestamptz
);
\i scripts/phase2a_historical_batch_repair_body.sql
rollback;
EOF

echo "generated $output"
echo "shared body sha256: $(shasum -a 256 scripts/phase2a_historical_batch_repair_body.sql | awk '{print \$1}')"
