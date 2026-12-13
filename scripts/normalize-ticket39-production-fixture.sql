-- Disposable rehearsal only. The historical Supabase bootstrap starts from
-- supabase/schema.sql, whose booking table predates the production contract
-- verified by Matthew. This normalizes an empty synthetic table to that
-- contract; it is never part of a production package or run against hosted DBs.
--
-- Removed legacy fixture requirements:
--   * NOT NULL columns bookings.rental_date, first_name, last_name, email,
--     phone, address, city, zip_code.
--   * bookings_city_check (Gilbert/Chandler/Mesa only).
--   * one_active_booking_per_date (partial uniqueness on one rental_date).
-- Retained/created production properties verified by preflight:
--   * booking_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE.
--   * customer_id, event times, and delivery address/city/zip NOT NULL.
--   * business_id nullable; rental_starts_at/rental_ends_at nullable.
--   * booking_items.rental_date NOT NULL.
-- Only the obsolete legacy date index and its city/date-dependent constraints
-- are removed. Any unexpected dependency fails closed. No inventory, tenant,
-- foreign-key, financial, trigger, RLS or authorization objects are dropped.
do $before$
declare
  v_city_check text;
  v_col text;
begin
  if to_regclass('public.bookings') is null then
    raise exception 'Disposable fixture is missing public.bookings';
  end if;
  if exists(select 1 from public.bookings) then
    raise exception 'Refusing to normalize a non-empty disposable bookings table';
  end if;
  foreach v_col in array array['rental_date','first_name','last_name','email','phone','address','city','zip_code'] loop
    if not exists (
      select 1 from pg_attribute a where a.attrelid='public.bookings'::regclass
       and a.attname=v_col and a.attnum>0 and not a.attisdropped and a.attnotnull
    ) then
      raise exception 'Expected legacy NOT NULL fixture column missing or changed: bookings.%',v_col;
    end if;
  end loop;

  select pg_get_constraintdef(oid) into v_city_check
  from pg_constraint where conrelid='public.bookings'::regclass
    and conname='bookings_city_check' and contype='c';
  if v_city_check is null or v_city_check not like '%Gilbert%'
     or v_city_check not like '%Chandler%' or v_city_check not like '%Mesa%' then
    raise exception 'Expected legacy three-city bookings_city_check fixture constraint not found';
  end if;

  if to_regclass('public.one_active_booking_per_date') is null
     or pg_get_indexdef('public.one_active_booking_per_date'::regclass) !~*
       '^CREATE UNIQUE INDEX one_active_booking_per_date ON public\.bookings USING btree \(rental_date\) WHERE .*status.*pending_payment.*paid.*confirmed' then
    raise exception 'Expected legacy one_active_booking_per_date fixture index definition not found';
  end if;
  if exists (
    select 1 from pg_constraint c
    cross join lateral unnest(c.conkey) key(attnum)
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=key.attnum
    where c.conrelid='public.bookings'::regclass and c.contype<>'n'
      and a.attname in ('rental_date','first_name','last_name','email','phone','address','city','zip_code')
      and c.conname<>'bookings_city_check'
  ) then
    raise exception 'Unexpected additional booking constraint depends on a legacy fixture column';
  end if;
  if exists (
    select 1 from pg_index i
    cross join lateral unnest(i.indkey) key(attnum)
    join pg_attribute a on a.attrelid=i.indrelid and a.attnum=key.attnum
    join pg_class idx on idx.oid=i.indexrelid
    where i.indrelid='public.bookings'::regclass
      and a.attname in ('rental_date','first_name','last_name','email','phone','address','city','zip_code')
      and idx.relname<>'one_active_booking_per_date'
  ) then
    raise exception 'Unexpected additional booking index depends on a legacy fixture column';
  end if;
end
$before$;

drop index public.one_active_booking_per_date;

alter table public.bookings
  drop column rental_date,
  drop column first_name,
  drop column last_name,
  drop column email,
  drop column phone,
  drop column address,
  drop column city,
  drop column zip_code;

-- The old schema.sql bootstrap does not define the production identity column.
-- The rehearsal is empty (asserted above), so adding it cannot rewrite data or
-- bypass any production constraint. Existing columns are verified unchanged.
do $normalize$
declare
  v_number_type oid;
  v_identity "char";
begin
  if not exists(select 1 from pg_attribute where attrelid='public.bookings'::regclass and attname='booking_number' and attnum>0 and not attisdropped) then
    alter table public.bookings add column booking_number bigint generated always as identity;
  end if;
  select atttypid,attidentity into v_number_type,v_identity from pg_attribute
   where attrelid='public.bookings'::regclass and attname='booking_number' and attnum>0 and not attisdropped;
  if v_number_type<>'bigint'::regtype or v_identity<>'a'
     or not (select attnotnull from pg_attribute where attrelid='public.bookings'::regclass and attname='booking_number') then
    raise exception 'booking_number does not match verified bigint GENERATED ALWAYS AS IDENTITY contract';
  end if;
  if not exists (
    select 1 from pg_constraint c where c.conrelid='public.bookings'::regclass and c.contype='u'
      and (select array_agg(a.attname order by k.ordinality)
           from unnest(c.conkey) with ordinality k(attnum,ordinality)
           join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum)=array['booking_number']::name[]
  ) then
    alter table public.bookings add constraint bookings_booking_number_key unique(booking_number);
  end if;

  if not exists(select 1 from pg_attribute where attrelid='public.bookings'::regclass and attname='customer_id' and attnum>0 and not attisdropped) then
    alter table public.bookings add column customer_id uuid not null;
  end if;
  if not exists(select 1 from pg_attribute where attrelid='public.bookings'::regclass and attname='delivery_address' and attnum>0 and not attisdropped) then
    alter table public.bookings add column delivery_address text not null;
  end if;
  if not exists(select 1 from pg_attribute where attrelid='public.bookings'::regclass and attname='delivery_city' and attnum>0 and not attisdropped) then
    alter table public.bookings add column delivery_city text not null;
  end if;
  if not exists(select 1 from pg_attribute where attrelid='public.bookings'::regclass and attname='delivery_state' and attnum>0 and not attisdropped) then
    alter table public.bookings add column delivery_state text;
  end if;
  if not exists(select 1 from pg_attribute where attrelid='public.bookings'::regclass and attname='delivery_zip' and attnum>0 and not attisdropped) then
    alter table public.bookings add column delivery_zip text not null;
  end if;

  alter table public.bookings alter column customer_id set not null;
  alter table public.bookings alter column delivery_address set not null;
  alter table public.bookings alter column delivery_city set not null;
  alter table public.bookings alter column delivery_zip set not null;
  if (select atttypid from pg_attribute where attrelid='public.bookings'::regclass and attname='customer_id')<>'uuid'::regtype
     or exists(select 1 from pg_attribute where attrelid='public.bookings'::regclass
       and attname in ('delivery_address','delivery_city','delivery_state','delivery_zip') and atttypid<>'text'::regtype) then
    raise exception 'Current booking identity or delivery columns have unexpected types';
  end if;
end
$normalize$;

do $assert_fixture$
declare
  v_col text;
begin
  foreach v_col in array array['rental_date','first_name','last_name','email','phone','address','city','zip_code'] loop
    if exists (select 1 from pg_attribute a where a.attrelid='public.bookings'::regclass
       and a.attname=v_col and a.attnum>0 and not a.attisdropped) then
      raise exception 'Disposable booking fixture retains legacy column bookings.%',v_col;
    end if;
  end loop;
  foreach v_col in array array['customer_id','event_start_time','event_end_time','delivery_address','delivery_city','delivery_state','delivery_zip','booking_number','business_id','rental_starts_at','rental_ends_at'] loop
    if not exists (select 1 from pg_attribute a where a.attrelid='public.bookings'::regclass
       and a.attname=v_col and a.attnum>0 and not a.attisdropped) then
      raise exception 'Disposable booking fixture lacks current contract column bookings.%',v_col;
    end if;
  end loop;
  if (select attnotnull from pg_attribute where attrelid='public.bookings'::regclass and attname='business_id') then
    raise exception 'Fixture business_id must remain nullable';
  end if;
  foreach v_col in array array['customer_id','event_start_time','event_end_time','delivery_address','delivery_city','delivery_zip'] loop
    if not (select attnotnull from pg_attribute where attrelid='public.bookings'::regclass and attname=v_col) then
      raise exception 'Fixture required column lost production NOT NULL property: bookings.%',v_col;
    end if;
  end loop;
  foreach v_col in array array['rental_starts_at','rental_ends_at'] loop
    if (select attnotnull from pg_attribute where attrelid='public.bookings'::regclass and attname=v_col) then
      raise exception 'Fixture rental timestamp must remain nullable: bookings.%',v_col;
    end if;
  end loop;
  if not exists (select 1 from pg_attribute a where a.attrelid='public.booking_items'::regclass
       and a.attname='rental_date' and a.attnum>0 and not a.attisdropped and a.attnotnull) then
    raise exception 'Disposable fixture must retain booking_items.rental_date NOT NULL';
  end if;
  if to_regclass('public.one_active_booking_per_date') is not null then
    raise exception 'Legacy date-only booking index remains in disposable fixture';
  end if;
end
$assert_fixture$;
