import test from "node:test";
import {readFile} from "node:fs/promises";
const root=process.env.PGLITE_TEST_ROOT;
test("canonical ledger trigger and confirmation preserve deposit on replay",{skip:!root},async()=>{
 const {PGlite}=await import(`${root}/dist/index.js`);
 const db=new PGlite();
 const read=(path:string)=>readFile(new URL(path,import.meta.url),"utf8");
 try{
  await db.exec(await read("./fixtures/jira173-deposit-postgres.sql"));
  const ledger=await read("../supabase/migrations/20261206000200_permanent_rental_payment_ledger.sql");
  const confirmation=await read("../supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql");
  for(const [name,source] of [["reconcile_booking_after_payment",ledger],["record_rental_stripe_payment",ledger],["confirm_legacy_rental_booking",confirmation]]){
   const start=source.indexOf(`function public.${name}(`);
   const end=source.indexOf("$$;",start);
   const sql=start<0||end<0?null:"create "+source.slice(start,end+3);
   if(!sql)throw new Error(`Missing ${name}`);
   await db.exec(sql);
  }
  await db.exec("create trigger reconcile_booking_after_payment_trigger after insert or update of status on public.payments for each row execute function public.reconcile_booking_after_payment()");
  await db.exec(await read("./fixtures/jira173-deposit-assertions.sql"));
 }finally{await db.close();}
});
