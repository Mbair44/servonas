-- Read-only. Stop unless every required=true row reports present=true.
with requirements(label,present,required) as (
 select 'legacy assisted direct RPC',to_regprocedure('public.create_assisted_rental_booking(uuid,uuid,jsonb,jsonb)') is not null,true union all
 select 'mobile assisted direct RPC',to_regprocedure('public.create_assisted_rental_booking_v2(uuid,uuid,jsonb,jsonb)') is not null,true union all
 select 'assisted package RPC',to_regprocedure('public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer)') is not null,true union all
 select 'new unpaid wrapper absent',to_regprocedure('public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb)') is null,true union all
 select 'bookings assisted_request_key',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='assisted_request_key'),true union all
 select 'bookings assisted_pricing_snapshot',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='assisted_pricing_snapshot'),true union all
 select 'bookings balance_due_cents',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='balance_due_cents'),true union all
 select 'bookings amount_paid_cents',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='amount_paid_cents'),true union all
 select 'bookings payment_request_never_expires',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='payment_request_never_expires'),true union all
 select 'bookings payment_request_expires_at',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='payment_request_expires_at'),true union all
 select 'bookings balance_charge_scheduled_for',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='balance_charge_scheduled_for'),true union all
 select 'bookings final_payment_authorized_at',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='final_payment_authorized_at'),true union all
 select 'bookings stripe_checkout_session_id',exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='stripe_checkout_session_id'),true union all
 select 'assisted request key uniqueness',exists(select 1 from pg_indexes where schemaname='public' and tablename='bookings' and indexname='bookings_assisted_request_key'),true
)
select label,present,required from requirements order by label;
