import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const root=process.env.PGLITE_TEST_ROOT;
test("production fee RPCs retain cap and capture identity on retries",{skip:!root},async()=>{
 const {PGlite}=await import(`${root}/dist/index.js`);
 const db=new PGlite();
 const read=(path:string)=>readFile(new URL(path,import.meta.url),"utf8");
 const functionSql=(source:string,name:string)=>{
  const start=source.indexOf(`create or replace function public.${name}(`);
  assert.ok(start>=0);
  const end=source.indexOf("end $$;",start);assert.ok(end>start);
  return source.slice(start,end+7);
 };
 try{
  await db.exec(await read("../scripts/fixtures/rental-deposit-fee-setup.sql"));
  await db.exec(functionSql(await read("../supabase/migrations/20261122000100_three_tier_pricing_phase_b.sql"),"reserve_platform_fee"));
  await db.exec(functionSql(await read("../supabase/migrations/20261123000100_platform_fee_application_fee_identity.sql"),"finalize_platform_fee_reservation"));
  await db.exec(await read("../scripts/fixtures/rental-deposit-fee-assert.sql"));
  for(let n=0;n<6;n++)await db.query("select * from reserve_platform_fee('00000000-0000-0000-0000-000000000001','2026-12-01','2027-01-01',$1,1000000,now()+interval '1 hour')",[`parallel-${n}`]);
  const row=(await db.query("select reserved_cents,captured_cents,cap_cents from platform_fee_cycles")).rows[0] as {reserved_cents:number;captured_cents:number;cap_cents:number};
  assert.equal(row.captured_cents,450);assert.ok(row.reserved_cents+row.captured_cents<=row.cap_cents);
 }finally{await db.close();}
});
