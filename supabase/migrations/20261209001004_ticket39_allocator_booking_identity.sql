begin;

-- Customer identity is persisted in customers and linked by customer_id.
-- The production bookings contract has no duplicated identity/address columns.
do $migration$
declare definition text:=pg_get_functiondef('public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)'::regprocedure);
begin
 if position('customer_id' in definition)=0 or position('delivery_address' in definition)=0
    or position('delivery_city' in definition)=0 or position('delivery_zip' in definition)=0
 then raise exception 'Allocator does not expose the verified production identity/address contract'; end if;
 if position('bookings(business_id,customer_id,status,rental_date,first_name' in replace(definition,' ',''))>0
 then raise exception 'Allocator unexpectedly references nonexistent duplicated booking columns'; end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
