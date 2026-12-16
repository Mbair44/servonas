import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

const uid=(n:number)=>`00000000-0000-0000-0000-${String(n).padStart(12,"0")}`;
const migration=new URL("../supabase/migrations/20261216183334_require_explicit_platform_admin_entitlement.sql",import.meta.url);
test("platform entitlement protects shared RLS and direct tax RPCs",async()=>{
 const db=new PGlite();
 try {
 await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb $$;
  create table public.admin_users(user_id uuid primary key,created_at timestamptz default now());
  alter table public.admin_users enable row level security;
  create policy own_admin on public.admin_users for select to authenticated using(user_id=auth.uid());
  grant usage on schema auth to authenticated,anon,service_role;
  create function public.is_servonas_platform_admin() returns boolean language sql stable security definer as $$ select false $$;
  create table businesses(id uuid primary key);
  create table business_members(business_id uuid,user_id uuid,role text);
  create table bookings(id uuid primary key,business_id uuid,job_id uuid,tax_snapshot jsonb,tax_cents bigint,
   total_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,status text,created_at timestamptz default now());
  create table invoices(id uuid primary key,business_id uuid,job_id uuid);
  create table payments(id uuid primary key,business_id uuid,booking_id uuid,job_id uuid,invoice_id uuid,
   provider text,provider_account_id text,provider_payment_intent_id text,status text,amount_cents bigint,
   refunded_amount_cents bigint default 0,payment_method_type text);
  create table payment_refunds(id uuid primary key,business_id uuid,payment_id uuid,status text,amount_cents bigint);
  create table business_payment_accounts(business_id uuid,provider text,provider_account_id text,charges_enabled boolean,onboarding_status text);
  create table booking_amendment_revisions(id uuid primary key,business_id uuid,booking_id uuid,amendment_id uuid,status text);
  create table booking_amendment_financial_adjustments(business_id uuid,booking_id uuid,revision_id uuid,amendment_id uuid,tax_adjustment_cents bigint);
  create table booking_amendment_financial_snapshots(business_id uuid,revision_id uuid,tax_snapshot jsonb);
  create table booking_amendments(id uuid primary key,business_id uuid,stripe_payment_intent_id text);
 `);
 for(const file of ["20261216000100_jira8_forward_tax_lifecycle.sql","20261216121628_jira8_final_payment_tax_recognition.sql","20261216163228_jira8_tenant_tax_activation.sql"])
  await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
 const q=async<T=any>(sql:string,args:any[]=[]) => (await db.query<T>(sql,args)).rows;
 const sql=await readFile(migration,"utf8");
 await assert.rejects(()=>db.exec(sql),/Provision at least one approved/);
 await db.exec("rollback");
 await q("insert into auth.users(id,email,email_confirmed_at,banned_until) values($1,'admin@example.com',now(),null),($2,'owner@servonas.com',now(),null),($3,'spoof@servonas.com',null,null),($4,'banned@servonas.com',now(),now()+interval '1 day'),($5,'staff@servonas.com',now(),null),($6,'banned-admin@example.com',now(),now()+interval '1 day'),($7,'unconfirmed-admin@example.com',null,null)",[1,2,3,4,5,6,7].map(uid));
 await q("insert into public.admin_users(user_id) values($1),($2),($3)",[uid(1),uid(6),uid(7)]);
 await q("insert into businesses values($1)",[uid(10)]);
 await q("insert into business_payment_accounts values($1,'stripe','acct_A',true,'complete')",[uid(10)]);
 await q("insert into business_members values($1,$2,'owner'),($1,$3,'staff')",[uid(10),uid(2),uid(5)]);
 await db.exec(sql);
 await db.exec(`create table public.platform_probe(id int);
  insert into public.platform_probe values(1);
  alter table public.platform_probe enable row level security;
  create policy platform_read on public.platform_probe for select to authenticated using(public.is_servonas_platform_admin());
  grant select on public.platform_probe to authenticated;
  set role authenticated;`);
 const impersonate=async(id:string)=>q("select set_config('test.actor',$1,false),set_config('test.jwt',$2,false)",[id,JSON.stringify({email:"spoof@servonas.com",email_verified:true,app_metadata:{role:"platform_admin"},user_metadata:{role:"platform_admin",email_verified:true}})]);
 for(const id of [uid(2),uid(3),uid(4),uid(5),uid(6),uid(7),""]){
  await impersonate(id);
  assert.equal((await q<any>("select public.is_servonas_platform_admin() ok"))[0].ok,false);
  assert.equal((await q<any>("select public.platform_admin_entitlement_verified() ok"))[0].ok,false);
  assert.equal((await q<any>("select count(*)::int n from public.platform_probe"))[0].n,0);
  await assert.rejects(()=>q("select public.admin_set_tax_lifecycle_global_pause(false,'spoof test')"),/Platform administration required/);
  await assert.rejects(()=>q("select public.admin_set_tax_lifecycle_tenant($1,'activate',now()+interval '1 day','spoof test')",[uid(10)]),/Platform administration required/);
  await assert.rejects(()=>q("select public.admin_recheck_forward_tax_booking($1,$2,'spoof test')",[uid(10),uid(11)]),/Platform administration required/);
 }
 await impersonate(uid(1));
 assert.equal((await q<any>("select public.is_servonas_platform_admin() ok"))[0].ok,true);
 assert.equal((await q<any>("select public.platform_admin_entitlement_verified() ok"))[0].ok,true);
 assert.equal((await q<any>("select count(*)::int n from public.platform_probe"))[0].n,1);
 await assert.rejects(()=>q("insert into public.admin_users(user_id) values($1)",[uid(2)]),/permission denied/);
 await assert.rejects(()=>q("truncate public.admin_users"),/permission denied/);
 await q("select public.admin_set_tax_lifecycle_tenant($1,'activate',now()+interval '1 day','authorized test')",[uid(10)]);
 await q("select public.admin_set_tax_lifecycle_global_pause(true,'authorized pause')");
 await db.exec("reset role");
 assert.equal((await q<any>("select paused from tax_lifecycle_global_control"))[0].paused,true);
 assert.equal((await q<any>("select count(*)::int n from tax_lifecycle_control_audit"))[0].n,2);
 await q("update auth.users set banned_until=now()+interval '1 day' where id=$1",[uid(1)]);
 await db.exec("set role authenticated");
 assert.equal((await q<any>("select public.is_servonas_platform_admin() ok"))[0].ok,false);
  assert.equal((await q<any>("select public.platform_admin_entitlement_verified() ok"))[0].ok,false);
 } finally {await db.close();}
});
