begin;

-- Production bookings do not have rental_date. Rental dates are represented by
-- rental_starts_at/rental_ends_at and booking_items.rental_date. Preserve the
-- deployed booking insert contract; this migration intentionally performs no
-- column rewrite.
do $migration$
declare definition text:=pg_get_functiondef('public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)'::regprocedure);
begin
 if position('rental_starts_at' in definition)=0 or position('rental_ends_at' in definition)=0
    or position('delivery_address' in definition)=0 or position('subtotal_cents' in definition)=0
 then raise exception 'Allocator does not expose the verified production booking contract'; end if;
 if position('bookings(business_id,customer_id,status,rental_date' in replace(definition,' ',''))>0 then
   raise exception 'Allocator unexpectedly references nonexistent bookings.rental_date';
 end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
