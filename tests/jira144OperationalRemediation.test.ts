import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {buildRentalEquipmentManifest} from "../lib/rentalEquipmentManifest.ts";
import {legacyElectricalSnapshot,electricalOperations,electricalCoverageLabel} from "../lib/electricalOperations.ts";
import {canManageFinancials,canManageCustomers} from "../lib/access.ts";

const item={id:"line",inventory_item_id:"listing",item_name_snapshot:"Mega Obstacle Course & Slide",quantity:1};
const allocations=[
 {booking_item_id:"line",listing_inventory_item_id:"listing",resource_inventory_item_id:"listing",resource_name_snapshot:"Mega Obstacle Course & Slide",quantity:1},
 {booking_item_id:"line",listing_inventory_item_id:"listing",resource_inventory_item_id:"rush",resource_name_snapshot:"Mega Rush Obstacle Course",quantity:1},
];
const base={items:[item],allocations,bundle:null,selection:null,accessories:[],photos:new Map<string,string>(),progress:[],taxSnapshot:null,pickupAt:null,editable:true};

test("job 137 separates one accepted rental from two distinct physical requirements",()=>{
 const result=buildRentalEquipmentManifest(base);
 assert.equal(result.status,"ready");
 assert.equal(result.acceptedRentals?.[0].quantity,1);
 assert.equal(result.acceptedRentals?.[0].resources.length,2);
 assert.deepEqual(result.rows.map(r=>r.quantity),[1,1]);
});
test("multiple units and resource multipliers remain physical quantities",()=>{
 const result=buildRentalEquipmentManifest({...base,items:[{...item,quantity:3}],allocations:allocations.map(a=>({...a,quantity:3}))});
 assert.equal(result.status,"ready");
 assert.equal(result.acceptedRentals?.[0].quantity,3);
 assert.deepEqual(result.rows.map(r=>r.quantity),[3,3]);
});
test("repeated projections deduplicate while conflicting projections fail closed",()=>{
 const result=buildRentalEquipmentManifest({...base,allocations:[...allocations,allocations[0]]});
 assert.equal(result.status,"ready"); assert.equal(result.rows.length,2);
 assert.equal(buildRentalEquipmentManifest({...base,allocations:[...allocations,{...allocations[0],quantity:2}]}).status,"unavailable");
});
test("package expansion preserves component quantities and resource mappings",()=>{
 const result=buildRentalEquipmentManifest({...base,items:[{...item,quantity:4}],
  bundle:{version:2,packages:[{quantity:2,components:[{inventoryItemId:"listing",name:"Mega",quantity:2}]}]},
  selection:{direct:[]},allocations:allocations.map(a=>({...a,quantity:4}))});
 assert.equal(result.status,"ready"); assert.equal(result.acceptedRentals?.[0].quantity,4);
 assert.deepEqual(result.rows.map(r=>r.quantity),[4,4]);
});
test("legacy customer power preserves listing outlets without claiming generator coverage",()=>{
 const s=legacyElectricalSnapshot([{...item,inventory_items:{power_outlets_required:2}},
  ],"electricity",false);
 assert.ok(s); assert.equal(electricalCoverageLabel(s),"Generator not requested");
 const lines=electricalOperations(s).join("\n");
 assert.match(lines,/2 legacy outlet/); assert.match(lines,/Customer reports suitable power/);
 assert.doesNotMatch(lines,/coverage approved|Required blowers: 0/);
});
test("unknown legacy requirements and generator requests remain unverified",()=>{
 const s=legacyElectricalSnapshot([{...item,inventory_items:null}],"unsure",true);
 assert.ok(s); assert.equal(s.officeReview,true);
 assert.match(electricalCoverageLabel(s),/coverage unverified/);
});
test("employee financial authorization remains narrower than customer management",()=>{
 for(const role of ["owner","admin","platform_admin"])assert.equal(canManageFinancials(role),true);
 for(const role of ["manager","staff","technician",null])assert.equal(canManageFinancials(role),false);
 assert.equal(canManageCustomers("manager"),true);
});

test("disposable PostgreSQL electrical migration behavior",async t=>{
 const db=new PGlite();
 try {
  await db.exec(`
   create role anon; create role authenticated;
   create schema auth;
   create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000099'::uuid $$;
   create function public.has_business_role(uuid,text[]) returns boolean language sql as $$ select true $$;
   create table businesses(id uuid primary key);
   create table jobs(id uuid primary key,business_id uuid);
   create table bookings(id uuid primary key,business_id uuid,job_id uuid,status text,
    electrical_snapshot jsonb,power_selection text,generator_coverage_confirmed boolean default false,
    rental_starts_at timestamptz,rental_ends_at timestamptz);
   create table booking_items(booking_id uuid,inventory_item_id uuid,quantity integer,status text);
   create table inventory_items(id uuid,business_id uuid,name text,power_outlets_required integer,power_instructions text);
   create table rental_power_profiles(business_id uuid,inventory_item_id uuid,state text,devices jsonb,
     customer_instructions text,internal_instructions text);
   create table job_addon_catalog(id uuid,business_id uuid,is_power_generator boolean);
   create table rental_generator_profiles(business_id uuid,catalog_id uuid,running_watts integer,surge_watts integer,voltage integer,circuits jsonb);
   create table job_addons(id uuid,business_id uuid,booking_id uuid,job_id uuid,catalog_id uuid,quantity integer);
   create table booking_electrical_snapshot_history(business_id uuid,booking_id uuid,source text,
    previous_snapshot jsonb,accepted_snapshot jsonb);
   create table job_communication_events(id integer,job_id uuid,template_key text,status text,processing_started_at timestamptz,message_body text);
   create function public.refresh_generator_electrical() returns trigger language plpgsql as $$ begin return null; end $$;
   create function public.refresh_pending_electrical_reminders() returns trigger language plpgsql as $$ begin return new; end $$;
   create trigger reminder_refresh after update of electrical_snapshot on bookings for each row execute function public.refresh_pending_electrical_reminders();
   create trigger generator_refresh after insert or update or delete on job_addons for each row execute function public.refresh_generator_electrical();
  `);
  await db.exec(readFileSync("supabase/migrations/20261216140000_jira144_operational_electrical_status.sql","utf8"));
  await db.exec(`
   insert into jobs values('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001');
   insert into bookings values('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002','confirmed',
    '{"state":"powered","items":[],"generatorSelected":true,"assessment":"sufficient","approval":{"userId":"staff"},"officeReview":false}',
    'electricity',true);
   insert into job_communication_events values
    (1,'00000000-0000-0000-0000-000000000002','reminder','queued',null,'Tenant welcome.'),
    (2,'00000000-0000-0000-0000-000000000002','reminder','sent',null,'Sent original'),
    (3,'00000000-0000-0000-0000-000000000002','reminder','queued',now(),'Processing original');
  `);
  await t.test("invalidated approval clears flag and refreshes only queued text",async()=>{
   await db.exec(`update bookings set electrical_snapshot='{"state":"powered","items":[],"generatorSelected":false,"assessment":"unknown","officeReview":true,"customerAnswer":"unsure"}'`);
   const b=await db.query<{generator_coverage_confirmed:boolean}>("select generator_coverage_confirmed from bookings");
   assert.equal(b.rows[0].generator_coverage_confirmed,false);
   const e=await db.query<{message_body:string}>("select message_body from job_communication_events order by id");
   assert.match(e.rows[0].message_body,/Tenant welcome/); assert.match(e.rows[0].message_body,/confirm electrical requirements/);
   assert.equal(e.rows[1].message_body,"Sent original"); assert.equal(e.rows[2].message_body,"Processing original");
  });
  await t.test("unknown starting loads cannot be approved",async()=>{
   await db.exec(`update bookings set electrical_snapshot='{"state":"powered","generatorSelected":true,"assessment":"sufficient","items":[{"state":"powered","devices":[{"voltage":120,"amps":5,"runningWatts":600,"startingWatts":1200}]}]}'`);
   await assert.rejects(db.exec("select approve_booking_generator_coverage('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003')"),/Verified sufficient/);
  });
  await t.test("job-linked generator changes refresh accepted snapshots and retain history",async()=>{
   await db.exec(`
    insert into inventory_items values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','Mega',2,null);
    insert into booking_items values('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004',1,'confirmed'),
     ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004',9,'cancelled');
    insert into job_addon_catalog values('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001',true);
    insert into job_addons values('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001',null,
     '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000005',1);
   `);
   const r=await db.query<{electrical_snapshot:{generatorSelected:boolean;items:Array<{quantity:number}>}}>("select electrical_snapshot from bookings");
   assert.equal(r.rows[0].electrical_snapshot.generatorSelected,true);
   assert.equal(r.rows[0].electrical_snapshot.items[0].quantity,1);
   await db.exec(`insert into rental_generator_profiles values(
    '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005',
    5000,8000,120,'[{"voltage":120,"amps":30,"surgeAmps":40,"outlets":4}]')`);
   const spec=await db.query<{watts:number}>(`select (electrical_snapshot->'generator'->'specifications'->>'running_watts')::int watts from bookings`);
   assert.equal(spec.rows[0].watts,5000);
   await db.exec("delete from job_addons");
   const after=await db.query<{electrical_snapshot:{generatorSelected:boolean}}>("select electrical_snapshot from bookings");
   assert.equal(after.rows[0].electrical_snapshot.generatorSelected,false);
   const history=await db.query<{n:number}>("select count(*)::int n from booking_electrical_snapshot_history");
   assert.ok(history.rows[0].n>=2);
  });
  await t.test("catalog removal clears job-linked generator coverage",async()=>{
   await db.exec(`
    insert into job_addons values('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001',null,
     '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000005',1);
    delete from job_addon_catalog;
    update job_addons set catalog_id=null;
   `);
   const r=await db.query<{generator:boolean;confirmed:boolean}>(`select
    (electrical_snapshot->>'generatorSelected')::boolean generator,generator_coverage_confirmed confirmed from bookings`);
   assert.deepEqual(r.rows[0],{generator:false,confirmed:false});
  });
  await t.test("approval and refresh execution grants are restricted",async()=>{
   const r=await db.query<{anon:boolean;authenticated:boolean;refresh:boolean}>(`select
    has_function_privilege('anon','public.approve_booking_generator_coverage(uuid,uuid)','execute') anon,
    has_function_privilege('authenticated','public.approve_booking_generator_coverage(uuid,uuid)','execute') authenticated,
    has_function_privilege('authenticated','public.refresh_booking_electrical_snapshot(uuid,uuid,text)','execute') refresh`);
   assert.deepEqual(r.rows[0],{anon:false,authenticated:true,refresh:false});
  });
 } finally {await db.close();}
});
