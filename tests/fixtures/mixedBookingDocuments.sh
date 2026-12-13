# The parent harness has the production booking, allocation and quote RPCs.
# Supply the existing invoice tables needed by the production constructor.
sql <<'SQL'
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
alter table businesses add column timezone text;
alter table jobs add column status text, add column is_deleted boolean not null default false,
 add column customer_id uuid, add column service_location_id uuid, add column title text,
 add column description text, add column service_id uuid, add column subtotal numeric,
 add column tax_amount numeric, add column discount_amount numeric;
alter table bookings add column amount_paid_cents bigint not null default 0, add column refunded_cents bigint not null default 0;
create table business_billing_settings(business_id uuid primary key,default_billing_method text,default_payment_terms_days int,
 review_before_processing boolean,invoice_prefix text,invoice_minimum_digits int,invoice_next_number bigint not null default 1,updated_at timestamptz);
create table customer_billing_profiles(id uuid,business_id uuid,customer_id uuid,use_business_defaults boolean,billing_method text,payment_terms_days int,auto_send_invoice boolean);
create table job_pricing_snapshots(id uuid,business_id uuid,job_id uuid,billing_method text,payment_terms_days int,auto_send_invoice boolean,
 quantity numeric,unit_price_cents bigint,discount_cents bigint,fee_cents bigint,taxable boolean,tax_rate_basis_points int,
 service_plan_id uuid,service_description text,service_id uuid);
create table invoices(id uuid primary key default gen_random_uuid(),business_id uuid,invoice_number text,customer_id uuid,
 service_location_id uuid,job_id uuid,service_plan_id uuid,job_pricing_snapshot_id uuid,billing_method_snapshot text,
 status text,title text,currency text,subtotal_cents bigint,discount_total_cents bigint,tax_total_cents bigint,
 fee_total_cents bigint,grand_total_cents bigint,balance_due_cents bigint,issue_date date,due_date date,source_key uuid,created_by uuid,
 updated_by uuid,is_deleted boolean not null default false, taxable_subtotal_cents bigint not null default 0,
 tax_display_mode text,tax_rate_basis_points int,amount_paid_cents bigint,amount_refunded_cents bigint,discount_snapshot jsonb);
create table invoice_line_items (business_id uuid,invoice_id uuid,service_id uuid,name_snapshot text,description_snapshot text,
 quantity numeric,unit_type_snapshot text,unit_price_cents bigint,discount_type text,discount_value numeric,line_discount_cents bigint,
 is_taxable boolean,tax_rate_basis_points int,line_subtotal_cents bigint,tax_amount_cents bigint,line_total_cents bigint,tax_provider_metadata jsonb);
create table invoice_fees(business_id uuid,invoice_id uuid,name_snapshot text,amount_cents bigint,sort_order int);
create table invoice_events(business_id uuid,invoice_id uuid,event_type text,actor_user_id uuid,metadata jsonb);
create table billing_audit_events(business_id uuid,customer_id uuid,service_plan_id uuid,job_id uuid,invoice_id uuid,event_type text,actor_user_id uuid,metadata jsonb);
SQL
sql -f supabase/migrations/20260730000300_bill_all_completed_jobs.sql
sql -f supabase/migrations/20261203000400_mixed_booking_documents.sql

# Production-shaped tax entries, with component tax grouped by package.
document_request="$(accepted_request 6 2033-08-02 0 33550)"
document_request="${document_request/000000000006/000000000066}"
document_request="$(python3 - "$document_request" "$house_id" "$table_id" "$pkg_id" "$chair_id" <<'PYTHON'
import json
import sys

request, house, table, package, chair = sys.argv[1:]
tax_lines = [
    {"id": item, "taxCents": cents, "discountCents": 0}
    for item, cents in [(house, 1950), (table, 200), (f"package:{package}:{table}", 360),
                         (f"package:{package}:{chair}", 540), ("delivery", 0)]
]
print(request.replace('[{"taxCents":3050}]', json.dumps(tax_lines))
             .replace('"subtotalCents":30500', '"taxableSubtotalCents":30500,"subtotalCents":30500'))
PYTHON
)"
document_receipt="$(q "$document_request")"
document_booking="${document_receipt%:*}"
document_job=85000000-0000-4000-8000-000000000001
unresolved_job=85000000-0000-4000-8000-000000000002
sql -qc "insert into jobs(id,business_id,status,customer_id,title)
 select '$document_job',business_id,'completed',customer_id,'Rental invoice fixture' from bookings where id='$document_booking';
 insert into jobs(id,business_id,status,customer_id,title)
 select '$unresolved_job',business_id,'completed',customer_id,'Unresolved payment fixture' from bookings where id='$payment_booking';
 update bookings set job_id='$document_job' where id='$document_booking';
 update bookings set job_id='$unresolved_job' where id='$payment_booking';"
create_document="set role service_role; select create_mixed_booking_invoice('$tenant','$document_job')"
reject_mixed "$create_document" 'must be confirmed'
reject_mixed "${create_document/$document_job/$unresolved_job}" 'must be confirmed'
reject_mixed "${create_document/service_role/authenticated}" 'permission denied'
reject_mixed "${create_document/$tenant/00000000-0000-0000-0000-000000000002}" 'no rows'
reject_mixed "set role service_role; select create_completed_job_invoice('$document_job')" 'accepted rental booking snapshot'
reject_mixed "update bookings set rental_starts_at=rental_starts_at+interval '1 day' where id='$document_booking'" 'require review'
reject_mixed "update bookings set total_cents=1 where id='$document_booking'" 'require review'
reject_mixed "update bookings set status='cancelled' where id='$payment_booking'" 'require review'
reject_mixed "update booking_items set quantity=1 where booking_id='$document_booking'" 'require review'
sql -qc "update bookings set notes='Saved nonfinancial note' where id='$document_booking'"
eq "$(q "select notes from bookings where id='$document_booking'")" 'Saved nonfinancial note' 'notes remain editable'
eq "$(demand "$document_booking")" 6:24 'blocked amendments do not change allocations'
# Fixture only. Phase 3C.5 does not implement this confirmation transition.
sql -qc "update bookings set status='confirmed',amount_paid_cents=8388,balance_due_cents=25162 where id='$document_booking'"
document_invoice="$(q "$create_document")"
eq "$(q "$create_document")" "$document_invoice" 'atomic invoice retry reuses invoice'
eq "$(q "select concat_ws(':',subtotal_cents,tax_total_cents,grand_total_cents,amount_paid_cents,balance_due_cents,status) from invoices where id='$document_invoice'")" 30500:3050:33550:8388:25162:draft 'stored totals and payments reconcile'
eq "$(q "select count(*)||':'||sum(line_subtotal_cents)||':'||sum(tax_amount_cents) from invoice_line_items where invoice_id='$document_invoice'")" 3:30500:3050 'package charged once'
eq "$(q "select description_snapshot from invoice_line_items where invoice_id='$document_invoice' and name_snapshot='Seating for 24'")" 'Includes 4 × Table, 24 × Chair per package' 'package component descriptions persist'
bad_receipt="$(q "$(accepted_request 67 2033-08-05 0 33550)")"
bad_booking="${bad_receipt%:*}"
bad_job=85000000-0000-4000-8000-000000000003
sql -qc "insert into jobs(id,business_id,status,customer_id,title)
 select '$bad_job',business_id,'completed',customer_id,'Malformed invoice fixture' from bookings where id='$bad_booking';
 update bookings set job_id='$bad_job',status='confirmed' where id='$bad_booking'"
reject_mixed "${create_document/$document_job/$bad_job}" 'invoice lines do not reconcile'
eq "$(q "select count(*) from invoices where job_id='$bad_job'")" 0 'failed invoice projection rolls back the header'
sql -qc "update rental_bundles set name='Updated after booking',weekday_price_cents=99999 where id='$pkg_id'"
eq "$(q "select name_snapshot||':'||unit_price_cents from invoice_line_items where invoice_id='$document_invoice' and description_snapshot is not null")" 'Seating for 24:9000' 'catalog changes preserve invoice history'
echo 'Mixed booking documents PostgreSQL fixture passed.'
