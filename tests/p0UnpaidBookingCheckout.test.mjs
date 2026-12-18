import test from "node:test";
import {readFile} from "node:fs/promises";
const {PGlite}=await import(process.env.PGLITE_MODULE_PATH || "@electric-sql/pglite");
const read=p=>readFile(new URL("../"+p,import.meta.url),"utf8");

test("unpaid deposit-split bookings can collect the full outstanding amount without weakening checkout safeguards",async()=>{
 const db=new PGlite();
 try {
  await db.exec(await read("scripts/p0_completion_payment_fixture.sql"));
  await db.exec("alter table bookings add column status text, add column deposit_cents bigint, add column paid_at timestamptz");
  await db.exec(await read("supabase/migrations/20261217060002_p0_checkout_collection_coordination.sql"));
  await db.exec(await read("supabase/migrations/20261218174312_p0_unpaid_booking_checkout_collectible_cap_hotfix.sql"));
  await db.exec("insert into bookings(id,business_id) values ('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001')");
  await db.exec(`-- Unpaid deposit split: full outstanding principal is collectible, but not a cent more.
begin;
select set_config('request.jwt.claim.role','service_role',true);
do $$declare b uuid:='00000000-0000-0000-0000-000000000001'; k uuid:='00000000-0000-0000-0000-000000000006'; c uuid; d uuid; begin
 if has_function_privilege('anon','public.claim_p0_booking_checkout(uuid,uuid,bigint,text)','EXECUTE') or has_function_privilege('authenticated','public.claim_p0_booking_checkout(uuid,uuid,bigint,text)','EXECUTE') then raise exception 'Checkout claim exposed'; end if;
 update bookings set status='pending_payment',total_cents=14783,deposit_cents=7392,balance_due_cents=7391,amount_paid_cents=0,paid_at=null,refunded_cents=0,payment_reconciliation_status='clear' where id=k;
 begin
  perform claim_p0_booking_checkout(b,k,14784,'overcharge');
  raise exception 'Overcharge accepted';
 exception when object_not_in_prerequisite_state then if sqlerrm<>'Balance unavailable' then raise; end if; end;
 c:=claim_p0_booking_checkout(b,k,14783,'full-payment');
 d:=claim_p0_booking_checkout(b,k,14783,'full-payment');
 if c is null or c is distinct from d then raise exception 'Unpaid checkout replay changed identity'; end if;
 begin
  perform claim_p0_booking_checkout(b,k,14783,'duplicate-payment');
  raise exception 'Concurrent full payment accepted';
 exception when object_not_in_prerequisite_state then if sqlerrm<>'Checkout already active' then raise; end if; end;
 update p0_booking_checkout_claims set status='expired' where id=c;
 c:=claim_p0_booking_checkout(b,k,7392,'deposit-payment');
 if c is null then raise exception 'Deposit refused'; end if;
 update p0_booking_checkout_claims set status='expired' where id=c;
 update bookings set amount_paid_cents=7392,paid_at=now() where id=k;
 begin
  perform claim_p0_booking_checkout(b,k,14783,'paid-overcharge');
  raise exception 'Paid deposit ignored';
 exception when object_not_in_prerequisite_state then if sqlerrm<>'Balance unavailable' then raise; end if; end;
 c:=claim_p0_booking_checkout(b,k,7391,'remaining-payment');
 if c is null then raise exception 'Remaining balance refused'; end if;
 update p0_booking_checkout_claims set status='expired' where id=c;
 update bookings set amount_paid_cents=0,paid_at=null where id=k;
 insert into booking_amendment_financial_adjustments(business_id,booking_id,adjustment_snapshot) values(b,k,'{"totalDeltaCents":-100}');
 begin
  perform claim_p0_booking_checkout(b,k,14783,'amended-full-payment');
  raise exception 'Amended booking incorrectly bypassed original cap';
 exception when object_not_in_prerequisite_state then if sqlerrm<>'Balance unavailable' then raise; end if; end;
 delete from booking_amendment_financial_adjustments where business_id=b and booking_id=k;
 update bookings set payment_reconciliation_status='reconciliation_required' where id=k;
 begin
  perform claim_p0_booking_checkout(b,k,7391,'reconciliation-blocked');
  raise exception 'Reconciliation-required booking accepted';
 exception when object_not_in_prerequisite_state then if sqlerrm<>'Balance unavailable' then raise; end if; end;
end$$;
rollback;
`);
 } finally {await db.close();}
});
