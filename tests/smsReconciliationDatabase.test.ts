import test from "node:test";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

test("SMS migration links duplicate upload ordinals atomically and isolates tenants",async()=>{
 const db=new PGlite();
 try{
  for(const path of [
   "../tests/fixtures/smsReconciliationSchema.sql",
   "../supabase/migrations/20261221220504_sms_persistence_reconciliation.sql",
   "../tests/fixtures/smsReconciliationAssertions.sql"
  ])await db.exec(await readFile(new URL(path,import.meta.url),"utf8"));
 }finally{await db.close();}
});
