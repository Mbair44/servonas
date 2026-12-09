begin;

do $migration$
declare
  definition text;
  old_insert constant text := 'insert into public.bookings(business_id,customer_id,status,rental_date,event_start_time,event_end_time,rental_starts_at,rental_ends_at,delivery_address,delivery_city,delivery_state,delivery_zip,notes,subtotal_cents,tax_cents,total_cents,agreement_accepted_at) values(v_business_id,v_customer_id,''pending_payment'',p_rental_date,p_event_start_time,p_event_end_time,v_start,v_end,trim(p_delivery_address),trim(p_delivery_city),''AZ'',trim(p_delivery_zip),nullif(trim(coalesce(p_notes,'''')),''''),v_total_cents,0,v_total_cents,now())';
  new_insert constant text := 'insert into public.bookings(business_id,customer_id,status,rental_date,first_name,last_name,email,phone,address,city,zip_code,event_start_time,event_end_time,rental_starts_at,rental_ends_at,delivery_address,delivery_city,delivery_state,delivery_zip,notes,amount_cents,subtotal_cents,tax_cents,total_cents,agreement_accepted_at) values(v_business_id,v_customer_id,''pending_payment'',p_rental_date,trim(p_first_name),trim(p_last_name),lower(trim(p_email)),trim(p_phone),trim(p_delivery_address),trim(p_delivery_city),trim(p_delivery_zip),p_event_start_time,p_event_end_time,v_start,v_end,trim(p_delivery_address),trim(p_delivery_city),''AZ'',trim(p_delivery_zip),nullif(trim(coalesce(p_notes,'''')),''''),v_total_cents,v_total_cents,0,v_total_cents,now())';
begin
  definition := pg_get_functiondef('public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)'::regprocedure);
  if strpos(definition, old_insert) = 0 then
    raise exception 'Unexpected allocator booking identity insert definition';
  end if;
  execute replace(definition, old_insert, new_insert);
end
$migration$;

notify pgrst, 'reload schema';
commit;
