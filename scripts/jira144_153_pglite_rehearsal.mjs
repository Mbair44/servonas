// Optional single-session fallback. Install @electric-sql/pglite outside the
// repository and set PGLITE_MODULE_PATH to its dist/index.js. This is not a
// substitute for the Supabase schema or the two-session concurrency gate.
const {PGlite}=await import(process.env.PGLITE_MODULE_PATH || '@electric-sql/pglite');
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>fs.readFileSync(p.startsWith('/')?p:root+p,'utf8');
const steps=[];
function expand(p){return read(p).replace(/^\\set .*$/gm,'').replace(/^\\ir (.+)$/gm,(_,f)=>expand('scripts/'+f));}
async function step(db,name,sql){
 try{const r=await db.exec(sql);steps.push({name,result:'PASS',statements:r.length,results:r.filter(x=>x.rows?.length).map(x=>x.rows)});return r;}
 catch(e){steps.push({name,result:'FAIL',message:e.message,code:e.code,where:e.where});throw e;}
}
async function baseline(){
 const db=new PGlite();
 await db.exec(read('scripts/fixtures/jira144_153_minimal_schema.sql'));
 const association=read('supabase/migrations/20261016000400_booking_customer_catalog_addons.sql');
 await db.exec(association.slice(association.indexOf('create or replace function public.enforce_job_addon_association_tenant()'),
  association.indexOf('create or replace function public.create_public_booking_with_customer_addons(')));
 const profile=read('supabase/migrations/20261215000200_jira104_144_power_configuration.sql');
 await db.exec(profile.slice(profile.indexOf('create function public.check_generator_inventory_tenant()'),
  profile.indexOf('-- Extend the existing reservation ledger')));
 const old=read('supabase/migrations/20261215000300_jira104_144_shared_resource_check.sql');
 await db.exec(old.slice(old.indexOf('create function public.assert_rental_resource_available'),old.indexOf('do $$'))+
 old.slice(old.indexOf('create or replace function public.reserve_customer_generator_inventory'),old.indexOf('revoke all on function'))+
 'create trigger reserve_customer_generator_inventory after insert on public.job_addons for each row execute function public.reserve_customer_generator_inventory();');
 return db;
}
const migration=read('supabase/migrations/20261216000200_jira144_153_generator_ledger.sql');
let db=await baseline();
try{
 await step(db,'candidate migration, empty minimal schema',migration);
 await step(db,'behavioral fixture',expand('scripts/jira144_153_generator_behavioral.sql'));
 await step(db,'policy and reconciliation fixture',expand('scripts/jira144_153_generator_policy.sql'));
 await step(db,'read-only preflight',read('docs/jira144-153-generator-reconciliation.sql'));
}catch(e){console.error('ERROR',e.message);}
await db.close();
db=await baseline();
try{
 await db.exec(migration);
 await step(db,'payment evidence and unlinked job cases',`
 begin;
 ${expand('scripts/jira144_153_generator_seed.sql')}
 insert into public.inventory_items values('14400000-0000-0000-0000-000000000061','12600000-0000-0000-0000-000000000001','Generator',10000,1,1,true);
 insert into public.job_addon_catalog values('14400000-0000-0000-0000-000000000031','12600000-0000-0000-0000-000000000001','Generator',5000,true);
 insert into public.rental_generator_profiles values('12600000-0000-0000-0000-000000000001','14400000-0000-0000-0000-000000000031','14400000-0000-0000-0000-000000000061');
 update public.bookings set status='pending_payment',payment_request_expires_at=now()-interval '1 hour',deposit_cents=2500
  where id='12600000-0000-0000-0000-000000000071';
 insert into public.payments(id,business_id,booking_id,status,amount_cents,refunded_amount_cents,paid_at)
 values(gen_random_uuid(),'12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000071','succeeded',1000,0,now());
 alter table public.job_addons disable trigger shared_generator_inventory;
 insert into public.job_addons(id,business_id,booking_id,catalog_id,origin,name_snapshot,quantity,unit_price_cents,subtotal_cents,tax_cents,total_cents)
 values('14400000-0000-0000-0000-000000000091','12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000071',
 '14400000-0000-0000-0000-000000000031','admin','Generator',1,5000,5000,0,5000);
 insert into public.jobs values('14400000-0000-0000-0000-000000000051','12600000-0000-0000-0000-000000000001','scheduled');
 insert into public.job_addons(id,business_id,job_id,catalog_id,origin,name_snapshot,quantity,unit_price_cents,subtotal_cents,tax_cents,total_cents)
 values('14400000-0000-0000-0000-000000000092','12600000-0000-0000-0000-000000000001','14400000-0000-0000-0000-000000000051',
 '14400000-0000-0000-0000-000000000031','admin','Generator',1,5000,5000,0,5000);
 alter table public.job_addons enable trigger shared_generator_inventory;
 do $$ begin
  if not public.generator_booking_reserves((select b from public.bookings b where id='12600000-0000-0000-0000-000000000071'))
   or not exists(select 1 from public.generator_inventory_reconciliation_report() where reconciliation_state='payment_mismatch')
  then raise exception 'Payment mismatch not protected'; end if;
  if not exists(select 1 from public.generator_inventory_reconciliation_report() where reconciliation_state='unlinked')
  then raise exception 'Unlinked job not reported'; end if;
  begin
   perform public.reconcile_generator_inventory();
   raise exception 'Expected reconciliation refusal' using errcode='P0004';
  exception when raise_exception then if sqlerrm not like '%manual review%' then raise; end if; end;
 end $$;
 rollback;`);
 steps.push({name:'payment mismatch and unlinked job assertions',result:'PASS',cases:2});
}catch(e){steps.push({name:'payment mismatch and unlinked job assertions',result:'FAIL',message:e.message});}
await db.close();
for(const conflict of [false,true]){
 db=await baseline();
 try{
  await db.exec(expand('scripts/jira144_153_generator_seed.sql')+`
   insert into public.inventory_items values('14400000-0000-0000-0000-000000000061','12600000-0000-0000-0000-000000000001','Generator',10000,1,1,true);
   insert into public.job_addon_catalog values('14400000-0000-0000-0000-000000000031','12600000-0000-0000-0000-000000000001','Generator',5000,true);
   insert into public.rental_generator_profiles values('12600000-0000-0000-0000-000000000001','14400000-0000-0000-0000-000000000031','14400000-0000-0000-0000-000000000061');
   insert into public.job_addons(id,business_id,booking_id,catalog_id,origin,name_snapshot,quantity,unit_price_cents,subtotal_cents,tax_cents,total_cents)
   values('14400000-0000-0000-0000-000000000091','12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000071','14400000-0000-0000-0000-000000000031','admin','Generator',1,5000,5000,0,5000);
  `);
  if(conflict)await db.exec(`insert into public.booking_items(id,booking_id,inventory_item_id,quantity) values('14400000-0000-0000-0000-000000000081','12600000-0000-0000-0000-000000000071','14400000-0000-0000-0000-000000000061',1);
  insert into public.booking_inventory_reservations(business_id,booking_id,booking_item_id,listing_inventory_item_id,resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
  values('12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000071','14400000-0000-0000-0000-000000000081','14400000-0000-0000-0000-000000000061','14400000-0000-0000-0000-000000000061',1,1,'2099-12-30 08:00+00','2099-12-30 12:00+00');`);
  if(conflict){
   let failed=false;try{await db.exec(migration);}catch(e){failed=e.message.includes('manual review');await db.exec('rollback');}
   const {rows}=await db.query("select to_regprocedure('public.reconcile_generator_inventory()') is null rolled_back");
   if(!failed||!rows[0].rolled_back)throw Error('Conflict did not roll back');
   steps.push({name:'conflicting migration atomic rollback',result:'PASS'});
  }else{
   await db.exec(migration);
   const {rows}=await db.query("select count(*)::int n from public.booking_inventory_reservations where job_addon_id is not null");
   if(rows[0].n!==1)throw Error('Expected one backfilled row');
   steps.push({name:'populated migration backfill',result:'PASS'});
  }
 }catch(e){steps.push({name:'populated migration '+conflict,result:'FAIL',message:e.message});}
 await db.close();
}
console.log(JSON.stringify(steps,null,2));
if(steps.some(s=>s.result==='FAIL'))process.exitCode=1;
