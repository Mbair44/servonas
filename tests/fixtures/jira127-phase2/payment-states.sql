\set ON_ERROR_STOP on
begin;
select set_config('test.role','service_role',true);
insert into public.businesses values ('00000000-0000-0000-0000-000000000001',false);
insert into public.business_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner');
insert into public.jobs(id,business_id,status,is_deleted) values ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001','scheduled',false);
insert into public.bookings(id,business_id,job_id,total_cents,balance_due_cents)
 values ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031',1000,0);
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
do $$ begin
 if public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031')->>'payment_state'='fully_paid'
 then raise exception 'missing invoice inferred paid'; end if;
end $$;
insert into public.invoices(id,business_id,job_id,status,is_deleted,balance_due_cents,grand_total_cents,amount_paid_cents,currency)
 values ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','paid',false,0,1000,1000,'USD');
do $$ begin
 if public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031')->>'payment_state'<>'financial_state_unavailable'
 then raise exception 'unsupported zero balance inferred paid'; end if;
end $$;
insert into public.payments values ('00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000051',1000,0,'succeeded','USD');
do $$ begin
 if public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031')->>'payment_state'<>'fully_paid'
 then raise exception 'verified payment not recognized'; end if;
end $$;
update public.invoices set grand_total_cents=0,amount_paid_cents=0;
update public.bookings set total_cents=0;
delete from public.payments;
do $$ begin
 if public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031')->>'payment_state'<>'no_payment_required'
 then raise exception 'zero-dollar booking not distinguished'; end if;
end $$;
update public.jobs set is_deleted=true;
do $$ begin
 if public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031')->>'payment_state'<>'financial_state_unavailable'
 then raise exception 'deleted job accessible'; end if;
end $$;
-- Exercise collection permission with the same authenticated identity.
insert into public.business_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000015','staff');
insert into public.employees values ('00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000015',true,'active',null);
insert into public.technician_profiles values ('00000000-0000-0000-0000-000000000072','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000015',true,true,true,false);
insert into public.job_assignments values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000072',true,'primary');
update public.invoices set grand_total_cents=12500,balance_due_cents=12500,amount_paid_cents=0,status='sent';
update public.bookings set total_cents=12500,balance_due_cents=12500;
update public.jobs set is_deleted=false;
select set_config('test.role','authenticated',true);
select set_config('test.uid','00000000-0000-0000-0000-000000000015',true);
set local role authenticated;
do $$ begin
 if (public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031')->>'collection_authorized')::boolean then raise exception 'collection default enabled'; end if;
 if exists(select 1 from public.jira127_financial_bookings) then raise exception 'technician financial view exposed'; end if;
end $$;
reset role;
update public.technician_profiles set can_collect_cash_check=true;
set local role authenticated;
do $$ declare result jsonb; begin
 result:=public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031');
 if not (result->>'collection_authorized')::boolean or (result->>'authorized_amount_cents')::bigint<>12500 then raise exception 'authorized collection unavailable'; end if;
 if public.can_manage_ordinary_financials('00000000-0000-0000-0000-000000000001') then raise exception 'collection grants financial access'; end if;
end $$;
reset role;
update public.technician_profiles set can_collect_cash_check=false;
set local role authenticated;
do $$ begin
 if (public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031')->>'collection_authorized')::boolean then raise exception 'revoked collection persists'; end if;
end $$;
rollback;
