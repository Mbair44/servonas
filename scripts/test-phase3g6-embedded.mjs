// Single-session PostgreSQL rehearsal; native concurrency is a Phase 3G.7 gate.
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const db=new PGlite();
const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222",u="33333333-3333-4333-8333-333333333333",v="44444444-4444-4444-8444-444444444444";
let n=0;const eq=(x,y)=>{assert.deepEqual(x,y);n++},q=async s=>(await db.query(s)).rows[0],reject=async s=>{await assert.rejects(()=>db.exec(s));n++};
try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 grant usage on schema auth to authenticated,service_role,anon;
 create table businesses(id uuid primary key,slug text,is_deleted boolean default false);
 create table business_members(business_id uuid,user_id uuid,role text);
 create function public.has_business_role(b uuid,r text[]) returns boolean language sql security definer as $$select exists(select 1 from public.business_members where business_id=b and user_id=auth.uid() and role=any(r))$$;
 create table minimal_registration_drafts(business_id uuid);
 create table personalized_workspace_setup(business_id uuid primary key,goals text[],task_states jsonb default '{}',
 choice_made boolean default true,dashboard_dismissed_at timestamptz,updated_at timestamptz default now());
 insert into auth.users values('${u}','owner@example.test',now()),('${v}','other@example.test',now());
 insert into businesses values('${a}','alpha',false),('${b}','beta',false);
 insert into business_members values('${a}','${u}','owner'),('${b}','${v}','owner');
 insert into minimal_registration_drafts values('${a}');
 insert into personalized_workspace_setup(business_id,goals,updated_at) values('${a}',array['inventory','payments'],now()-interval '8 days'),('${b}',array['inventory'],now()-interval '8 days');`);
 await db.exec(await readFile(new URL("../supabase/migrations/20261220140027_phase3g_onboarding_support.sql",import.meta.url),"utf8"));
 await db.exec(`set test.uid='${u}';set role authenticated;select set_onboarding_reminders('${a}',true);`);
 await reject(`select set_onboarding_reminders('${b}',true)`);
 await reject("select * from due_onboarding_reminders(array[24,72,168,336])");
 await db.exec("reset role");
 // Enrollment starts a new inactivity window.
 await db.exec("update onboarding_reminder_preferences set enabled_at=now()-interval '8 days'");
 const due="select * from due_onboarding_reminders(array[24,72,168,336])";
 eq((await q(due)).stage,3);
 eq((await q(`select claim_onboarding_reminder('${a}','${v}',3,array[24,72,168,336],array['inventory','payments'],'{}','owner@example.test') v`)).v,false);
 eq((await q(`select claim_onboarding_reminder('${a}','${u}',3,array[24,72,168,336],array['inventory','payments'],'{}','owner@example.test') v`)).v,true);
 eq((await q(`select claim_onboarding_reminder('${a}','${u}',3,array[24,72,168,336],array['inventory','payments'],'{}','owner@example.test') v`)).v,false);
 await db.exec(`update personalized_workspace_setup set task_states='{"inventory":"deferred","payments":"deferred"}' where business_id='${a}'`);
 eq((await db.query(due)).rows.length,0);
 await db.exec(`update personalized_workspace_setup set task_states='{}',dashboard_dismissed_at=now() where business_id='${a}'`);
 eq((await db.query(due)).rows.length,0);
 await db.exec(`update personalized_workspace_setup set dashboard_dismissed_at=null,updated_at=now()-interval '15 days' where business_id='${a}';
 select disable_onboarding_reminders('${a}','${u}');`);
 eq((await db.query(due)).rows.length,0);
 await db.exec(`set test.uid='${v}';set role authenticated;`);
 await reject(`select set_onboarding_reminders('${b}',true)`);
 eq((await db.query("select * from onboarding_reminder_preferences")).rows.length,0);
 await db.exec("reset role");
 console.log(`Phase 3G.6 embedded SQL: ${n} assertions passed (single session).`);
}finally{await db.close()}
