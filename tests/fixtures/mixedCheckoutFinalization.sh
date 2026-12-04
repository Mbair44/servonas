# Minimal production-shaped money tables. The deployed fee routines run verbatim.
sql <<'SQL'
alter table booking_settings add column rental_deposit_percent numeric default 25;
alter table bookings add column stripe_payment_intent_id text, add column paid_at timestamptz;
create table payments(
 id uuid primary key default gen_random_uuid(),booking_id uuid references bookings(id),business_id uuid references businesses(id),customer_id uuid,
 provider text,provider_payment_id text,provider_account_id text,provider_payment_intent_id text,provider_checkout_session_id text,
 provider_charge_id text,amount_cents bigint,currency text,status text,payment_method_type text,paid_at timestamptz,idempotency_key text,
 platform_fee_cents bigint,net_amount_cents bigint,refunded_amount_cents bigint not null default 0,
 unique(business_id,idempotency_key),unique(provider,provider_account_id,provider_payment_intent_id));
create table payment_refunds(business_id uuid,payment_id uuid references payments(id),provider_refund_id text unique,idempotency_key text,
 amount_cents bigint,status text,reason text,requested_by uuid,completed_at timestamptz,unique(business_id,idempotency_key));
alter table booking_change_audit add column old_values jsonb;
create table business_payment_accounts(business_id uuid,provider text,provider_account_id text,unique(business_id,provider));
SQL
sql -f supabase/migrations/20261122000200_three_tier_platform_fee_lifecycle.sql
sql -f supabase/migrations/20261122000400_platform_fee_refunds_disputes.sql
sql -f supabase/migrations/20261123000100_platform_fee_application_fee_identity.sql
sql -f supabase/migrations/20261203000500_mixed_checkout_finalization.sql
sql -f supabase/migrations/20261204000100_rental_setup_checkout_integrity.sql
sql -qc "update rental_bundles set name='Seating for 24',weekday_price_cents=9000 where id='$pkg_id';
 update business_pricing_profiles set plan_key='growth',rollout_enabled=true,billing_anchor_at=date_trunc('month',now()) where business_id='$tenant';
 insert into business_payment_accounts values('$tenant','stripe','acct_fixture');
 update booking_settings set rental_deposit_percent=0 where business_id='$tenant'"
revision="$(q "select updated_at from rental_bundles where id='$pkg_id'")"
actor=86000000-0000-4000-8000-000000000001
new_attempt(){
 local key="$1" day="$2" amount="$3" result
 result="$(q "$(accepted_request "$key" "$day" "$amount" "$((33550-amount))")")"
 printf '%s' "${result%:*}"
}
finalize(){
 local booking="$1" number="$2" amount="$3" fee="${4:-0}" fee_id='null' evidence
 if [[ "$amount" == 0 ]];then evidence=null;else
  if [[ "$fee" != 0 ]];then fee_id="\"fee_$number\"";fi
  evidence="'$(printf '{"account":"acct_fixture","session":"cs_%s","intent":"pi_%s","charge":"ch_%s","amount":%s,"currency":"USD","feeAmount":%s,"feeId":%s}' "$number" "$number" "$number" "$amount" "$fee" "$fee_id")'"
 fi
 printf "set role service_role; select finalize_mixed_checkout('%s','%s',(select quote_fingerprint from mixed_checkout_payment_state where booking_id='%s'),%s);" "$tenant" "$booking" "$booking" "$evidence"
}
prepare_attempt(){
 local booking="$1" amount="$2" fee_amount="${3:-0}" fee_id="${4:-}"
 sql -qc "set role service_role; select freeze_mixed_checkout_session('$tenant','$booking',jsonb_build_object(
 'line_items',jsonb_build_array(jsonb_build_object('quantity',1,'price_data',jsonb_build_object('currency','usd','unit_amount',$amount))),
 'payment_intent_data',jsonb_build_object('application_fee_amount',$fee_amount),
 'metadata',jsonb_build_object('business_id',business_id,'mixed_booking_id',booking_id,'mixed_quote_fingerprint',quote_fingerprint,
 'servonas_fee_reservation_id',nullif('$fee_id','')))) from mixed_checkout_payment_state where booking_id='$booking'" >/dev/null
}
reserve_fee(){
 q "select r.reservation_id||':'||r.fee_cents from pricing_billing_cycle_bounds(date_trunc('month',now())) cycle
 cross join lateral reserve_platform_fee('$tenant',cycle.cycle_starts_at,cycle.cycle_ends_at,'mixed-rental-checkout:$1',$2,now()+interval '1 hour') r"
}
record_allocation(){
 sql -qc "insert into platform_payment_allocations(business_id,payment_key,charged_amount_cents,eligible_amount_cents,eligible_charge_cents,eligible_tax_cents,tax_split_status,currency,allocation_version,payment_flow,allocation_reason)
 select business_id,stripe_key,(accepted_quote->>'depositCents')::int,(accepted_quote->>'depositCents')::int,
 (accepted_quote#>>'{paymentAllocation,eligibleChargeCents}')::int,(accepted_quote#>>'{paymentAllocation,eligibleTaxCents}')::int,
 'available','USD',1,'public_rental_checkout','mixed fixture' from mixed_checkout_payment_state where booking_id='$1'"
}
cancel_attempt(){
 printf "set role service_role; select release_mixed_checkout('%s','%s','staff_cancelled',null,null,'%s');" "$tenant" "$1" "$actor"
}
wait_for_race(){
 local name="$1" attempt
 for attempt in $(seq 1 65); do
  if [[ "$(q "select count(*) from pg_stat_activity where application_name='$name' and wait_event='PgSleep'")" == 1 ]];then return;fi
 done
 echo "Concurrent fixture did not enter transaction: $name" >&2
 return 1
}

deposit_booking="$(new_attempt 81 2033-08-09 8388)"
fee_receipt="$(reserve_fee "$deposit_booking" 8388)"
eq "${fee_receipt#*:}" 252 'existing fee engine rounds the eligible deposit at three percent'
eq "$(reserve_fee "$deposit_booking" 8388)" "$fee_receipt" 'fee reservation replay'
record_allocation "$deposit_booking"
prepare_attempt "$deposit_booking" 8388 252 "${fee_receipt%:*}"
deposit_finalize="$(finalize "$deposit_booking" deposit 8388 252)"
reject_mixed "${deposit_finalize/8388/8387}" 'does not match'
reject_mixed "${deposit_finalize/USD/CAD}" 'does not match'
reject_mixed "${deposit_finalize/acct_fixture/acct_other}" 'does not match'
reject_mixed "${deposit_finalize/$tenant/00000000-0000-0000-0000-000000000002}" 'no rows'
reject_mixed "${deposit_finalize/service_role/authenticated}" 'permission denied'
reject_mixed "set role service_role; select finalize_mixed_checkout('$tenant','$deposit_booking','tampered',null)" 'identity does not match'
reject_mixed "$(cancel_attempt "$deposit_booking")" 'Only unsubmitted'
sql -qc "set application_name='mixed_finalize_first'; begin; $deposit_finalize select pg_sleep(2); commit" >"$root/mixed-finalize-race.log" 2>&1 &
worker=$!
wait_for_race mixed_finalize_first
eq "$(q "$deposit_finalize")" finalized 'second connection replays finalization'
reject_mixed "$(cancel_attempt "$deposit_booking")" 'Payment must be resolved'
wait "$worker"
eq "$(q "select count(*) from payments where booking_id='$deposit_booking'")" 1 'one payment across concurrent connections'
eq "$(q "select status||':'||amount_paid_cents||':'||tax_cents||':'||balance_due_cents from bookings where id='$deposit_booking'")" confirmed:8388:3050:25162 'deposit, balance and original tax'
eq "$(q "select provider_payment_intent_id||':'||eligible_tax_cents from platform_payment_allocations where payment_key='mixed-rental-checkout:$deposit_booking'")" pi_deposit:763 'payment identity associated with deposit tax allocation'
eq "$(q "select count(*) from platform_fee_ledger where provider_payment_id='pi_deposit' and event_type='captured'")" 1 'fee captures once'
claim="$(q "set role service_role; select claim_mixed_checkout_fulfillment('$tenant','$deposit_booking')")"
[[ -n "$claim" ]]
eq "$(q "set role service_role; select claim_mixed_checkout_fulfillment('$tenant','$deposit_booking')")" '' 'only one fulfillment worker can claim'
q "set role service_role; select finish_mixed_checkout_fulfillment('$tenant','$deposit_booking','$claim',false)" >/dev/null
eq "$(q "select fulfillment_status from mixed_checkout_payment_state where booking_id='$deposit_booking'")" failed 'failed delivery remains durable'
sql -qc "update mixed_checkout_payment_state set fulfillment_retry_at=clock_timestamp() where booking_id='$deposit_booking'"
claim="$(q "set role service_role; select claim_mixed_checkout_fulfillment('$tenant','$deposit_booking')")"
q "set role service_role; select finish_mixed_checkout_fulfillment('$tenant','$deposit_booking','$claim',true)" >/dev/null
eq "$(q "select fulfillment_status from mixed_checkout_payment_state where booking_id='$deposit_booking'")" complete 'retry can complete delivery'

sql -qc "update platform_fee_cycles set captured_cents=9890 where business_id='$tenant'"
full_booking="$(new_attempt 82 2033-08-12 33550)"
fee_receipt="$(reserve_fee "$full_booking" 33550)"
eq "${fee_receipt#*:}" 10 'existing billing-cycle cap limits full-payment fee'
record_allocation "$full_booking"
prepare_attempt "$full_booking" 33550 10 "${fee_receipt%:*}"
eq "$(q "$(finalize "$full_booking" full 33550 10)")" finalized 'full payment finalizes'
eq "$(q "select captured_cents from platform_fee_cycles where business_id='$tenant'")" 9900 'fee cycle stays at cap'
eq "$(q "select balance_due_cents from bookings where id='$full_booking'")" 0 'full payment leaves no balance'

invoice_booking="$(new_attempt 83 2033-08-15 0)"
eq "$(q "$(finalize "$invoice_booking" invoice 0)")" finalized 'invoice later finalizes under tenant policy'
eq "$(q "$(finalize "$invoice_booking" invoice 0)")" finalized 'invoice-later replay'
eq "$(q "select status||':'||amount_paid_cents||':'||balance_due_cents from bookings where id='$invoice_booking'")" confirmed:0:33550 'invoice later preserves outstanding balance without declaring payment'
eq "$(q "select count(*) from payments where booking_id='$invoice_booking'")" 0 'invoice later creates no payment record'

cancel_booking="$(new_attempt 84 2033-08-18 0)"
cancel_sql="$(cancel_attempt "$cancel_booking")"
sql -qc "set application_name='mixed_cancel_first'; begin; $cancel_sql select pg_sleep(2); commit" >"$root/mixed-cancel-race.log" 2>&1 &
worker=$!
wait_for_race mixed_cancel_first
reject_mixed "$(finalize "$cancel_booking" invoice 0)" 'Invoice later is unavailable'
wait "$worker"
eq "$(q "$cancel_sql")" released 'cancellation is idempotent'
eq "$(demand "$cancel_booking")" 6:24 'cancellation keeps historical resource snapshots'
new_attempt 85 2033-08-18 0 >/dev/null

expired="$(new_attempt 86 2033-08-21 8388)"
prepare_attempt "$expired" 8388
eq "$(q "set role service_role; select release_mixed_checkout('$tenant','$expired','stripe_expired','cs_expired','acct_fixture',null)")" released 'terminal session releases stock'
eq "$(q "$(finalize "$expired" expired 8388)")" refund_required 'late success after release is recorded without confirmation'
eq "$(q "select status from bookings where id='$expired'")" expired 'late payment does not reactivate booking'
verify_refund="set role service_role; select resolve_mixed_checkout_refund('$tenant','$expired','$actor','[{\"id\":\"re_fixture\",\"amount\":8388}]')"
reject_mixed "${verify_refund/8388/8387}" 'verified full refund'
eq "$(q "$verify_refund")" refunded 'verified refund resolves the booking'
eq "$(q "$verify_refund")" refunded 'refund replay does not duplicate money history'
eq "$(q "select count(*) from payment_refunds where provider_refund_id='re_fixture'")" 1 'refund appears once'

removed="$(new_attempt 87 2033-08-24 8388)"
prepare_attempt "$removed" 8388
sql -qc "delete from booking_inventory_reservations where booking_id='$removed' and resource_inventory_item_id='$table_id'"
eq "$(q "$(finalize "$removed" removed 8388)")" refund_required 'lost allocations never confirm even when payment succeeds'
eq "$(q "select status from bookings where id='$removed'")" pending_payment 'unresolved paid booking never confirms'
abandoned="$(new_attempt 88 2033-08-27 8388)"
sql -qc "update mixed_checkout_payment_state set created_at=now()-interval '2 hours' where booking_id='$abandoned'"
eq "$(q "set role service_role; select release_mixed_checkout('$tenant','$abandoned','never_submitted',null,null,null)")" released 'definitively unsubmitted checkout expires'
eq "$(q "select bundle_snapshot#>>'{packages,0,unitPriceCents}' from booking_bundle_selections where booking_id='$cancel_booking'")" 9000 'booking snapshots are preserved'
# A fully verified fee refund reuses existing provider refund accounting.
sql -qc "update platform_fee_cycles set captured_cents=9600 where business_id='$tenant'"
unavailable="$(new_attempt 89 2033-08-30 8388)"
fee_receipt="$(reserve_fee "$unavailable" 8388)"
record_allocation "$unavailable"
prepare_attempt "$unavailable" 8388 252 "${fee_receipt%:*}"
sql -qc "delete from booking_inventory_reservations where booking_id='$unavailable' and resource_inventory_item_id='$table_id'"
eq "$(q "$(finalize "$unavailable" unavailable 8388 252)")" refund_required 'unfulfilled payment records its real application fee'
fee_refund_sql="set role service_role; select resolve_mixed_checkout_refund('$tenant','$unavailable','$actor','[{\"id\":\"re_withfee\",\"amount\":8388}]')"
reject_mixed "$fee_refund_sql" 'application fee refund requires reconciliation'
q "select record_platform_fee_refund('${fee_receipt%:*}','re_withfee','fr_fixture',8388,252,'stripe-fee-refund:re_withfee')" >/dev/null
eq "$(q "$fee_refund_sql")" refunded 'verified fee and customer refunds reconcile'
eq "$(q "select captured_cents from platform_fee_cycles where business_id='$tenant'")" 9852 'refund does not reopen the fee cap'

invoice_request="${document_request/000000000066/000000000090}"
invoice_request="${invoice_request//2033-08-02/2033-09-03}"
invoice_receipt="$(q "$invoice_request")"
document_booking_final="${invoice_receipt%:*}"
eq "$(q "$(finalize "$document_booking_final" invoice 0)")" finalized 'invoice later finalization with document-grade tax lines'
invoice_job_final=86000000-0000-4000-8000-000000000090
sql -qc "insert into jobs(id,business_id,status,customer_id,title)
 select '$invoice_job_final',business_id,'completed',customer_id,'Finalized checkout invoice fixture' from bookings where id='$document_booking_final';
 update bookings set job_id='$invoice_job_final' where id='$document_booking_final';"
q "set role service_role; select create_mixed_booking_invoice('$tenant','$invoice_job_final')" >/dev/null
eq "$(q "select grand_total_cents||':'||tax_total_cents||':'||balance_due_cents from invoices where job_id='$invoice_job_final'")" 33550:3050:33550 'confirmed invoice later can generate its authoritative invoice'
# Accepted setup must travel with the money and inventory snapshots through
# retries and invoice creation. Use the same RPCs as all other fixture attempts.
setup_request(){
 local key="$1" day="$2" selected="$3" fee="$4" deposit="$5"
 python3 - "$(accepted_request "$key" "$day" 0 33550)" "$selected" "$fee" "$deposit" "$house_id" "$table_id" "$pkg_id" "$chair_id" <<'PYTHON'
import json, sys
request, selected, fee, deposit, house, table, package, chair = sys.argv[1:]
selected, fee, deposit = selected == "true", int(fee), int(deposit)
setup = {"version": 1, "serviceId": "rental_setup_service", "offered": True, "eligible": True,
         "selected": selected, "name": "Furniture setup", "description": "Room arrangement",
         "quantities": {"Tables": 4, "Chairs": 24}, "pricesByCategory": {"Tables": 300, "Chairs": 50},
         "minimumChargeCents": 1500, "feeCents": fee}
start = request.index('{"businessId":')
end = request.rindex("','acct_fixture'")
quote = json.loads(request[start:end])
quote["snapshot"]["setupService"] = quote["setupService"] = setup
quote["snapshot"]["lines"] = [
    {"id": key, "taxCents": 0, "discountCents": 0}
    for key in (house, table, f"package:{package}:{table}", f"package:{package}:{chair}", "delivery")
]
if selected:
    quote["snapshot"]["lines"].append({"id": "rental_setup_service", "amountCents": fee,
        "taxCents": 0, "taxable": False, "discountCents": 0})
quote.update(subtotalCents=30500 + fee, taxCents=0, deliveryFeeCents=2500, totalCents=33000 + fee,
             depositCents=deposit, remainingBalanceCents=33000 + fee - deposit, taxableSubtotalCents=0)
quote["paymentAllocation"].update(expectedPaymentCents=deposit, eligibleTaxCents=0, eligibleChargeCents=deposit)
print(request[:start] + json.dumps(quote) + request[end:])
PYTHON
}
echo "Verifying purchased mixed setup."
purchased_request="$(setup_request 95 2034-03-11 true 2400 17700)"
purchased_attempt="$(q "$purchased_request")"
purchased_booking="${purchased_attempt%:*}"
eq "$(q "$purchased_request")" "$purchased_attempt" 'setup quote replay reuses durable attempt'
eq "$(q "select concat_ws(':',b.total_cents,b.deposit_cents,b.tax_snapshot#>>'{setupService,feeCents}',s.accepted_quote#>>'{setupService,feeCents}') from bookings b join mixed_checkout_payment_state s on s.booking_id=b.id where b.id='$purchased_booking'")" 35400:17700:2400:2400 'accepted setup is retained with quote and booking'
record_allocation "$purchased_booking"
prepare_attempt "$purchased_booking" 17700
eq "$(q "$(finalize "$purchased_booking" setup 17700)")" finalized 'setup deposit finalizes'
eq "$(q "$(finalize "$purchased_booking" setup 17700)")" finalized 'duplicate setup deposit delivery replays'
eq "$(q "select count(*) from payments where booking_id='$purchased_booking'")" 1 'setup deposit recorded once'
setup_job=85000000-0000-4000-8000-000000000095
sql -qc "insert into jobs(id,business_id,status,customer_id,title)
 select '$setup_job',business_id,'completed',customer_id,'Rental invoice fixture' from bookings where id='$purchased_booking';
 update bookings set job_id='$setup_job' where id='$purchased_booking';"
setup_invoice="$(q "set role service_role; select create_mixed_booking_invoice('$tenant','$setup_job')")"
eq "$(q "select count(*)||':'||sum(unit_price_cents) from invoice_line_items where invoice_id='$setup_invoice' and tax_provider_metadata->>'serviceId'='rental_setup_service'")" 1:2400 'invoice has exactly one identified setup line'
eq "$(q "select grand_total_cents||':'||balance_due_cents from invoices where id='$setup_invoice'")" 35400:17700 'setup invoice preserves accepted charge and balance'
for selection in true false; do
 echo "Verifying invoice-later setup selection: $selection."
 if [[ "$selection" == true ]]; then setup_key=96; setup_day=21; else setup_key=97; setup_day=31; fi
 later_attempt="$(q "$(setup_request "$setup_key" "2034-03-$setup_day" "$selection" 0 0)")"
 later_booking="${later_attempt%:*}"
 eq "$(q "$(finalize "$later_booking" setup-later 0)")" finalized 'invoice-later setup finalizes'
 eq "$(q "select concat_ws(':',tax_snapshot#>>'{setupService,selected}',tax_snapshot#>>'{setupService,feeCents}',balance_due_cents) from bookings where id='$later_booking'")" "$selection:0:33000" 'complimentary and declined states survive invoice-later booking'
done
individual_job=85000000-0000-4000-8000-000000000098
sql -qc "insert into jobs(id,business_id,status,customer_id,title,subtotal,tax_amount,discount_amount)
 select '$individual_job',business_id,'completed',customer_id,'Individual setup invoice',139,0,0 from bookings where id='$purchased_booking';
 insert into bookings(business_id,customer_id,job_id,status,subtotal_cents,tax_cents,discount_cents,delivery_fee_cents,total_cents,
  amount_paid_cents,refunded_cents,balance_due_cents,tax_snapshot)
 select business_id,customer_id,'$individual_job','confirmed',11400,0,0,2500,13900,6950,0,6950,tax_snapshot
 from bookings where id='$purchased_booking';"
individual_invoice="$(q "set role service_role; select invoice_id from create_completed_job_invoice('$individual_job')")"
eq "$(q "select count(*)||':'||sum(line_subtotal_cents)||':'||sum(line_total_cents) from invoice_line_items where invoice_id='$individual_invoice'")" 2:13900:13900 'individual invoice splits setup without increasing totals'
eq "$(q "select grand_total_cents||':'||amount_paid_cents||':'||balance_due_cents from invoices where id='$individual_invoice'")" 13900:6950:6950 'individual setup invoice retains deposit credit and remaining balance'
echo 'Mixed setup payment and invoice PostgreSQL fixture passed.'
echo 'Mixed checkout finalization PostgreSQL fixture passed.'
