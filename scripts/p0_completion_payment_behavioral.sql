create function public.p0_test_claim(amount bigint default 800, account text default 'acct_test')
returns uuid language sql as $$
 select operation_id from public.claim_completed_job_payment_operation(
 '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003',
 '00000000-0000-0000-0000-000000000004',account,'completion_balance_v1',
 '00000000-0000-0000-0000-000000000005',null,amount,'USD')$$;
grant execute on function public.p0_test_claim(bigint,text) to anon,authenticated,service_role;
set role anon;
select set_config('request.jwt.claim.role','anon',false);
do $$begin begin perform p0_test_claim(); raise exception 'anonymous accepted'; exception when insufficient_privilege then null; end; end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
do $$begin begin perform p0_test_claim(); raise exception 'authenticated accepted'; exception when insufficient_privilege then null; end; end$$;
reset role;
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $$begin
 begin perform p0_test_claim(801); raise exception 'stale amount accepted'; exception when serialization_failure then null; end;
 begin perform p0_test_claim(800,'acct_other'); raise exception 'wrong account accepted'; exception when insufficient_privilege then null; end;
end$$;
reset role;
update bookings set final_payment_authorized_at=null;
set role service_role;
do $$begin begin perform p0_test_claim(); raise exception 'unauthorized accepted'; exception when insufficient_privilege then null; end; end$$;
reset role;
update bookings set final_payment_authorized_at=now(),amount_paid_cents=1000,balance_due_cents=0;
update invoices set balance_due_cents=0;
set role service_role;
do $$begin begin perform p0_test_claim(0); raise exception 'zero accepted'; exception when invalid_parameter_value then null; end; end$$;
reset role;
update bookings set amount_paid_cents=200,balance_due_cents=800;
update invoices set balance_due_cents=800;
insert into payments(id,business_id,invoice_id,job_id,status,amount_cents) values
 ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003','pending',800);
set role service_role;
do $$begin begin perform p0_test_claim(); raise exception 'pending payment accepted'; exception when object_not_in_prerequisite_state then null; end; end$$;
reset role;
delete from payments;
set role service_role;
do $$declare a uuid; b uuid; begin
 a:=p0_test_claim(); b:=p0_test_claim();
 if a is null or a is distinct from b then raise exception 'claim was not idempotent'; end if;
end$$;
reset role;
