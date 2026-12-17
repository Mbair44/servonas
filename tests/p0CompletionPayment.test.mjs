import test from "node:test";
import {readFile} from "node:fs/promises";
const {PGlite}=await import(process.env.PGLITE_MODULE_PATH || "@electric-sql/pglite");
const read=p=>readFile(new URL("../"+p,import.meta.url),"utf8");
test("canonical completion payment claim enforces authorization and current balances",async()=>{
 const db=new PGlite();
 try {
  for(const p of ["scripts/p0_completion_payment_fixture.sql","supabase/migrations/20261217060000_p0_completion_payment_claim.sql","supabase/migrations/20261217060001_p0_verified_payment_retry.sql","supabase/migrations/20261217060002_p0_checkout_collection_coordination.sql","supabase/migrations/20261217060003_p0_completion_billing_receipts.sql","scripts/p0_completion_payment_seed.sql","scripts/p0_completion_payment_behavioral.sql","scripts/p0_completion_payment_coordination.sql"]) await db.exec(await read(p));
 } finally {await db.close();}
});
