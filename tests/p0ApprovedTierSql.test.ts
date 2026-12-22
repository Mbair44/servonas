import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

test("approved tier SQL gates writes and caps AI in an isolated SQL fixture",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon;create role authenticated;create role service_role;
   create schema auth;create function auth.role() returns text language sql as $$select null::text$$;
   create table businesses(id uuid primary key);
   create function p0_effective_entitlement_plan(uuid) returns text language sql as $$select case when $1='00000000-0000-4000-8000-000000000001'::uuid then 'starter' else 'growth' end$$;
   create table business_timekeeping_settings(business_id uuid,enabled boolean);
   create table time_shifts(business_id uuid);create table time_breaks(business_id uuid);
   create table time_punch_events(business_id uuid);create table time_correction_requests(business_id uuid);
   create table workforce_roles(id uuid,business_id uuid,is_system_default boolean);
   create table employee_role_assignments(business_id uuid,workforce_role_id uuid,is_active boolean);
   create table customer_imports(business_id uuid,file_extension text,source_type text);
   create table business_google_ads_connections(business_id uuid,status text);
   create table business_ad_platform_connections(business_id uuid,status text);
   create table business_ai_assistant_access(business_id uuid,enabled boolean);
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261222000100_p0_approved_tier_assignments.sql",import.meta.url),"utf8"));
  const starter="00000000-0000-4000-8000-000000000001",growth="00000000-0000-4000-8000-000000000002";
  await db.exec(`insert into businesses values('${starter}'),('${growth}')`);
  await assert.rejects(db.exec(`insert into business_timekeeping_settings values('${starter}',true)`),/unavailable/);
  await db.exec(`insert into business_timekeeping_settings values('${growth}',true)`);
  await assert.rejects(db.exec(`insert into workforce_roles values(gen_random_uuid(),'${starter}',false)`),/Scale/);
  await db.exec(`insert into customer_imports values('${starter}','csv','spreadsheet')`);
  await assert.rejects(db.exec(`insert into customer_imports values('${starter}','xlsx','spreadsheet')`),/format/);
  await db.exec(`insert into business_ai_assistant_access values('${growth}',true)`);
  const reserve=async()=> (await db.query<{allowed:boolean}>(`select p0_reserve_assistant_request('${growth}',1) allowed`)).rows[0].allowed;
  assert.equal(await reserve(),true);assert.equal(await reserve(),false);
 }finally{await db.close();}
});
