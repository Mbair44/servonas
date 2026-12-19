// Single-session migration rehearsal. Independent-session concurrency requires
// test-launch-remediation-postgres.sh.
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path,root),"utf8");
const migrations = await readdir(new URL("supabase/migrations/",root));
const names = migrations.filter(name=>name.endsWith("_launch_entitlement_invitation_security.sql"));
assert.equal(names.length,1);
const db = new PGlite();
let count=0;
const query = async sql => (await db.query(sql)).rows[0];
const check = (actual,expected) => {assert.deepEqual(actual,expected);count++;};
const a="00000000-0000-0000-0000-000000000001", b="00000000-0000-0000-0000-000000000002", c="00000000-0000-0000-0000-000000000003";
const u="00000000-0000-0000-0000-000000000011", v="00000000-0000-0000-0000-000000000012";
async function rejects(sql){await assert.rejects(()=>db.exec(sql));count++;}
try {
 await db.exec(await read("scripts/fixtures/launch-remediation-bootstrap.sql"));
 await db.exec(await read("supabase/migrations/"+names[0]));
 await db.exec(`insert into auth.users values('${u}','owner@example.test',now()),('${v}','other@example.test',null);
 insert into businesses(id,name) values('${a}','Internal'),('${b}','Starter'),('${c}','Legacy');
 set test.admin='yes'; set test.uid='${u}';
 insert into platform_business_owner_setups(business_id,owner_email,owner_status,customer_type)
 values('${a}','owner@example.test','not_invited','internal_test');
 insert into business_entitlements(business_id,entitlement_key,status,source,metadata) values
 ('${b}','starter','active','system','{"provisioned_by":"self_service"}'),('${c}','growth','active','billing_sync','{}');`);
 check((await query(`select entitlement_key from business_entitlements where business_id='${a}'`)).entitlement_key,"pilot");
 check((await query(`select count(*)::int n from business_entitlement_audit_events where business_id='${a}'`)).n,1);
 await db.exec(`select ensure_internal_test_entitlement('${a}','retry internal')`);
 check((await query(`select count(*)::int n from business_entitlements where business_id='${a}'`)).n,1);
 await rejects(`select ensure_internal_test_entitlement('${c}','wrong type')`);
 await db.exec("set test.admin='no'");
 await rejects(`select ensure_internal_test_entitlement('${a}','unauthorized')`);
 await rejects(`select activate_admin_created_business_owner('${a}','${v}','other@example.test')`);
 await rejects(`select activate_admin_created_business_owner('${a}','${u}','other@example.test')`);
 check((await query("select has_function_privilege('authenticated','activate_admin_created_business_owner(uuid,uuid,text)','execute') allowed")).allowed,false);
 check((await query("select has_function_privilege('anon','claim_manual_booking_allowance(uuid,text,uuid)','execute') allowed")).allowed,false);
 // An injected membership failure must roll back the entire activation.
 await db.exec(`create function fail_member() returns trigger language plpgsql as $$begin raise exception 'injected'; end$$;
 create trigger fail_member before insert on business_members for each row execute function fail_member();`);
 await rejects(`select activate_admin_created_business_owner('${a}','${u}','owner@example.test')`);
 check((await query(`select owner_user_id from businesses where id='${a}'`)).owner_user_id,null);
 check((await query(`select owner_status from platform_business_owner_setups where business_id='${a}'`)).owner_status,"not_invited");
 await db.exec("drop trigger fail_member on business_members");
 await db.exec(`select activate_admin_created_business_owner('${a}','${u}','owner@example.test');
 select activate_admin_created_business_owner('${a}','${u}','owner@example.test');`);
 check((await query(`select count(*)::int n from business_members where business_id='${a}' and user_id='${u}'`)).n,1);
 await db.exec(`set test.admin='yes';select admin_mark_owner_invitation_status('${a}','invited',now(),null,'${u}')`);
 check((await query(`select owner_status from platform_business_owner_setups where business_id='${a}'`)).owner_status,"activated");
 for(let i=0;i<10;i++)check((await query(`select allowed from claim_manual_booking_allowance('${b}','k${i}',null)`)).allowed,true);
 check((await query(`select allowed from claim_manual_booking_allowance('${b}','overflow',null)`)).allowed,false);
 check((await query(`select reason from claim_manual_booking_allowance('${b}','k0',null)`)).reason,"idempotent");
 check((await query(`select allowed from claim_manual_booking_allowance('${c}','legacy',null)`)).allowed,true);
 check((await query(`select entitlement_key from business_entitlements where business_id='${c}'`)).entitlement_key,"growth");
 console.log(`${count} embedded PostgreSQL assertions passed. No native concurrency evidence.`);
} finally {await db.close();}
