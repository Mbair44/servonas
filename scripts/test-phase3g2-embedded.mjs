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
 const a="00000000-0000-0000-0000-000000000011",b="00000000-0000-0000-0000-000000000012",staff="00000000-0000-0000-0000-000000000013";
 const actor=async id=>db.exec(`reset role;set test.uid='${id}';set role authenticated;`);
 await db.exec(`insert into auth.users values('${a}','a@example.test',now()),('${b}','b@example.test',now()),('${staff}','s@example.test',now());
 update secure_foundation_rollout_control set paused=false;update minimal_registration_control set enabled=true;`);
 await actor(a);const first=(await q("select complete_minimal_registration('Alpha',0) id")).id;
 await actor(b);const second=(await q("select complete_minimal_registration('Beta',0) id")).id;
 await db.exec(`reset role;insert into business_members values('${first}','${staff}','staff');`);
 await actor(a);check((await q("select count(*)::int n from personalized_workspace_setup")).n,1);
 await reject(`select update_personalized_workspace_setup('${second}',1,array['website'],null,null)`);
 await reject("update personalized_workspace_setup set choice_made=true");
 const ids=["inventory","bookings","website","online_bookings","payments","employees","communications"];
 let version=1;
 for(let mask=0;mask<128;mask++){
  const goals=ids.filter((_,i)=>mask&(1<<i));
  const array=goals.length?"array["+goals.map(x=>"'"+x+"'").join(",")+"]":"array[]::text[]";
  const row=await q(`select update_personalized_workspace_setup('${first}',${version},${array},null,null) s`);
  check(row.s.goals,goals);check(row.s.choice_made,true);version=row.s.version;
 }
 await reject(`select update_personalized_workspace_setup('${first}',1,array['website'],null,null)`);
 await reject(`select update_personalized_workspace_setup('${first}',${version},array['bad'],null,null)`);
 let row=await q(`select update_personalized_workspace_setup('${first}',${version},array['website'],null,null) s`);version=row.s.version;
 row=await q(`select update_personalized_workspace_setup('${first}',${version},null,'website','deferred') s`);version=row.s.version;
 check(row.s.task_states.website,"deferred");
 row=await q(`select update_personalized_workspace_setup('${first}',${version},null,'website','active') s`);version=row.s.version;
 check(row.s.task_states,{});
 await reject(`select update_personalized_workspace_setup('${first}',${version},null,'payments','opened')`);
 await actor(staff);await reject(`select start_personalized_workspace_setup('${second}')`);
 await reject(`select update_personalized_workspace_setup('${first}',${version},array['website'],null,null)`);
 await actor(b);check((await q("select count(*)::int n from personalized_workspace_setup")).n,1);
 await db.exec(`reset role;delete from personalized_workspace_setup where business_id='${second}';`);
 await actor(b);await db.exec(`select start_personalized_workspace_setup('${second}')`);
 check((await q("select count(*)::int n from personalized_workspace_setup")).n,1);
 await db.exec("reset role");check((await q("select count(*)::int n from business_website_settings")).n,0);
 console.log(`Phase 3G.2 embedded SQL: ${n} assertions passed (single session).`);
}finally{await db.close();}
