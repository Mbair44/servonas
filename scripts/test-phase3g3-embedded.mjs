// Syntax and single-session behavior smoke test only. Native concurrency is separate.
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
const db=new PGlite();
let n=0;
const check=(a,b)=>{assert.deepEqual(a,b);n++};
const q=async sql=>(await db.query(sql)).rows[0];
const reject=async sql=>{await assert.rejects(()=>db.exec(sql));n++};
try{
 await db.exec(await read("scripts/fixtures/self-service-provisioning-bootstrap.sql"));
 const base=await read("supabase/migrations/20260727001000_epic_2_1_checkpoint_1_onboarding_foundation.sql");
 await db.exec(base.slice(base.indexOf("create or replace function public.create_business_workspace("),base.indexOf("grant execute on function public.create_business_workspace")));
 const canonical=await read("supabase/migrations/20261218140146_phase2c_rental_activation.sql");
 await db.exec(canonical.slice(0,canonical.indexOf("-- Only the new self-service")));
 const pricing=await read("supabase/migrations/20261122000100_three_tier_pricing_phase_b.sql");
 const boundsStart=pricing.indexOf("create or replace function public.pricing_billing_cycle_bounds(");
 await db.exec(pricing.slice(boundsStart,pricing.indexOf("end $$;",boundsStart)+7));
 const launch=await read("supabase/migrations/20261219142748_launch_entitlement_invitation_security.sql");
 const allowanceStart=launch.indexOf("create or replace function public.claim_manual_booking_allowance(");
 await db.exec(launch.slice(allowanceStart,launch.indexOf("revoke all on function public.claim_manual_booking_allowance",allowanceStart)));
 // The bootstrap has an older 12-argument stub. The production revocation targets 13.
 await db.exec("create function public.create_guided_business_workspace(text,text,text,text,text,text,text,text,text,text,text,text,text) returns public.businesses language sql as $$select null::public.businesses$$");
 await db.exec(await read("supabase/migrations/20261219172426_secure_self_service_provisioning.sql"));

 await db.exec(await read("supabase/migrations/20261220050000_phase3g_minimal_registration.sql"));

 await db.exec("create function public.is_business_member(b uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.business_members where business_id=b and user_id=auth.uid())$$");
 await db.exec(await read("supabase/migrations/20261220060000_phase3g_personalized_setup.sql"));

 await db.exec(await read("scripts/fixtures/phase3g3-defaults-bootstrap.sql"));
 const a="00000000-0000-0000-0000-000000000011",b="00000000-0000-0000-0000-000000000012",legacy="00000000-0000-0000-0000-000000000013";
 const actor=async id=>db.exec(`reset role;set test.uid='${id}';set role authenticated;`);
 await db.exec(`insert into auth.users values('${a}','a@example.test',now()),('${b}','b@example.test',now()),('${legacy}','legacy@example.test',now());
 update secure_foundation_rollout_control set paused=false;update minimal_registration_control set enabled=true;`);
 await actor(legacy);const old=(await q("select complete_minimal_registration('Legacy',0) id")).id;
 await db.exec("reset role");
 await db.exec(await read("supabase/migrations/20261220070000_phase3g_intelligent_defaults.sql"));
 check((await q("select count(*)::int n from business_defaults_review")).n,0);
 await actor(legacy);check((await q("select get_business_defaults_review('"+old+"') s")).s,null);
 check((await q("select complete_minimal_registration('Legacy',0) id")).id,old);
 await actor(a);const first=(await q("select complete_minimal_registration('Alpha',0) id")).id;
 check((await q("select complete_minimal_registration('Alpha',0) id")).id,first);
 await actor(b);const second=(await q("select complete_minimal_registration('Beta',0) id")).id;
 await actor(a);await reject(`select get_business_defaults_review('${second}')`);
 await reject(`select save_business_defaults_draft('${second}',1,'{}')`);
 let state=(await q(`select get_business_defaults_review('${first}') s`)).s;
 check(state.timezone,"UTC");check(Number(state.deposit),0);check(state.days.length,7);check(state.draft_version,1);
 const draft=JSON.stringify({timezone:"America/Phoenix",days:[1,2,3,4,5],opens:"08:00",closes:"20:00",deposit:50});
 check((await q(`select save_business_defaults_draft('${first}',1,'${draft}') v`)).v,2);
 await reject(`select save_business_defaults_draft('${first}',1,'${draft}')`);
 state=(await q(`select get_business_defaults_review('${first}') s`)).s;
 check(state.draft.deposit,50);check(Number(state.deposit),0);
 await reject(`select save_business_defaults_draft('${first}',2,'{"timezone":"UTC","days":[7],"opens":"08:00","closes":"20:00","deposit":50}')`);
 const review=(version,confirm,skip=false)=>`select review_business_defaults('${first}','${state.fingerprint}','America/Phoenix',array[1,2,3,4,5]::smallint[],'08:00','20:00',50,${confirm},${skip},${version})`;
 await reject(review(1,true));await db.exec(review(2,false));
 state=(await q(`select get_business_defaults_review('${first}') s`)).s;
 check(Number(state.deposit),0);check(state.days,[1,2,3,4,5]);
 await db.exec(review(state.draft_version,true));
 state=(await q(`select get_business_defaults_review('${first}') s`)).s;check(Number(state.deposit),50);
 await reject(`select review_business_defaults('${first}','00000000000000000000000000000000','UTC',array[1]::smallint[],'08:00','20:00',10,true,false,${state.draft_version})`);
 await db.exec(review(state.draft_version,false,true));
 await db.exec("reset role");
 check((await q(`select enabled from booking_settings where business_id='${first}'`)).enabled,false);
 check((await q(`select enabled from business_inbound_sms_settings where business_id='${first}'`)).enabled,false);
 check((await q(`select auto_reply_enabled from business_inbound_sms_settings where business_id='${first}'`)).auto_reply_enabled,false);
 check((await q(`select count(*)::int n from business_website_settings`)).n,0);
 check((await q(`select count(*)::int n from business_defaults_review`)).n,2);
 check((await q(`select count(*)::int n from booking_settings where business_id='${old}'`)).n,0);
 console.log(`Phase 3G.3 embedded SQL: ${n} assertions passed (single session).`);
}finally{await db.close();}
