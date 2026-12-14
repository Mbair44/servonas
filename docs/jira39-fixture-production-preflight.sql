-- READ ONLY: run in production and return these result rows before using the
-- disposable fixture normalization or retrying a release package. No changes.
with expected_legacy_columns(name) as (
  values ('rental_date'),('first_name'),('last_name'),('email'),('phone'),('address'),('city'),('zip_code')
), required_current_columns(name) as (
  values ('customer_id'),('rental_starts_at'),('rental_ends_at'),('delivery_address'),('delivery_city'),('delivery_state'),('delivery_zip')
), booking_columns as (
  select column_name,is_nullable,column_default from information_schema.columns
  where table_schema='public' and table_name='bookings'
), item_columns as (
  select column_name,is_nullable,column_default from information_schema.columns
  where table_schema='public' and table_name='booking_items'
)
select 'legacy_booking_column'::text as check_type, e.name as object_name,
       (c.column_name is not null)::text as present,
       case when c.column_name is null then 'absent' else 'nullable='||c.is_nullable||'; default='||coalesce(c.column_default,'<none>') end as detail
from expected_legacy_columns e left join booking_columns c on c.column_name=e.name
union all
select 'required_booking_column',r.name,(c.column_name is not null)::text,
       case when c.column_name is null then 'absent' else 'nullable='||c.is_nullable||'; default='||coalesce(c.column_default,'<none>') end
from required_current_columns r left join booking_columns c on c.column_name=r.name
union all
select 'required_booking_item_column','booking_items.rental_date',(c.column_name is not null)::text,
       case when c.column_name is null then 'absent' else 'nullable='||c.is_nullable||'; default='||coalesce(c.column_default,'<none>') end
from (values (1)) as seed(n) left join item_columns c on c.column_name='rental_date'
union all
select 'index_definition','public.one_active_booking_per_date',(i.indexrelid is not null)::text,
       case when i.indexrelid is null then 'absent' else pg_get_indexdef(i.indexrelid) end
from (values (to_regclass('public.one_active_booking_per_date'))) expected(index_oid)
left join pg_index i on i.indexrelid=expected.index_oid
union all
select 'booking_constraint',conname,'present',pg_get_constraintdef(oid)
from pg_constraint where conrelid=to_regclass('public.bookings')
union all
select 'booking_index',indexname,'present',indexdef
from pg_indexes where schemaname='public' and tablename='bookings'
union all
select 'inventory_reservation_constraint',conname,'present',pg_get_constraintdef(oid)
from pg_constraint where conrelid=to_regclass('public.booking_inventory_reservations')
union all
select 'booking_trigger',t.tgname,'present',pg_get_triggerdef(t.oid)
from pg_trigger t where t.tgrelid=to_regclass('public.bookings') and not t.tgisinternal
union all
select 'allocator_function','public.allocate_timed_rental_booking',
       (p.oid is not null)::text,
       case when p.oid is null then 'MISSING' else pg_get_functiondef(p.oid) end
from (values (to_regprocedure('public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)'))) s(oid)
left join pg_proc p on p.oid=s.oid
order by 1,2;
