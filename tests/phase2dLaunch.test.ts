import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {platformLabelFromHost,suggestPlatformLabel,validPlatformLabel} from "../lib/platformSubdomain";

test("platform hostnames accept only a single safe nonreserved label",()=>{
 assert.equal(suggestPlatformLabel("Évent & Party Rentals"),"event-party-rentals");
 assert.equal(suggestPlatformLabel("admin"),"rental-business");
 assert.equal(platformLabelFromHost("Party-Co.Servonas.com."),"party-co");
 for(const host of ["admin.servonas.com","a.b.servonas.com","evil.servonas.com.example.org","-bad.servonas.com","servonas.com"])
  assert.equal(platformLabelFromHost(host),null);
 assert.equal(validPlatformLabel("Aname"),false);
});

// Embedded SQL smoke test only. Independent-session evidence comes from the native CI workflow.
test("launch SQL smoke: reservation, publication, editing and authorization",async()=>{
 const db=new PGlite(),read=(p:string)=>readFile(p,"utf8");
 try{
  await db.exec(await read("tests/fixtures/phase2b-onboarding.sql"));
  const legacy=await read("supabase/migrations/20260727001000_epic_2_1_checkpoint_1_onboarding_foundation.sql");
  await db.exec(legacy.match(/create or replace function public\.create_business_workspace[\s\S]*?end\$\$;/)![0]);
  await db.exec(await read("supabase/migrations/20261218042106_phase2b_verified_onboarding.sql"));
  await db.exec(await read("tests/fixtures/phase2c-rental.sql"));
  await db.exec(await read("supabase/migrations/20261218140146_phase2c_rental_activation.sql"));
  await db.exec(await read("supabase/migrations/20261218150100_phase2d_website_launch.sql"));
  const scalar=async(sql:string)=>Object.values((await db.query(sql)).rows[0] as object)[0];
  const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222";
  await db.exec(`insert into auth.users values('${a}','a@example.com',now()),('${b}','b@example.com',now())`);
  const actor=async(id:string)=>db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false);set role authenticated;`);
  await actor(a);
  const business=await scalar("select provision_customer_onboarding('Desert Rentals','new')");
  assert.equal(await scalar(`select phase2d_address_available('${business}','admin')`),false);
  assert.equal(await scalar(`select phase2d_reserve_address('${business}','desert-rentals')`),"desert-rentals");
  await assert.rejects(db.exec(`select phase2d_publish_website('${business}',false,'desert-rentals')`),/Confirmation required/);
  await db.exec(`select phase2d_publish_website('${business}',true,'desert-rentals')`);
  await db.exec(`select phase2d_edit_website('${business}','Welcome','Rentals','About us',true)`);
  await actor(b);
  await assert.rejects(db.exec(`select phase2d_edit_website('${business}','Bad','Bad','Bad',true)`),/access required/);
  await db.exec("reset role");
  await assert.rejects(db.exec(`insert into inventory_items(business_id,name,slug,daily_price_cents,stock_quantity,active)
   values('${business}','Unreviewed','unreviewed',100,1,true)`),/Review rental safety/);
  assert.equal(await scalar("select guided_launch from business_website_settings"),true);
  assert.equal(await scalar("select status from business_website_settings"),"published");
  assert.equal(await scalar("select hero_heading from business_website_settings"),"Welcome");
  assert.equal(await scalar("select has_function_privilege('anon','phase2d_publish_website(uuid,boolean,text)','execute')"),false);
 }finally{await db.close();}
});
