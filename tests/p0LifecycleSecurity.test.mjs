import test from "node:test";
import {readFile} from "node:fs/promises";
const {PGlite}=await import(process.env.PGLITE_MODULE_PATH || "@electric-sql/pglite");
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("P0 lifecycle privileged RPC and financial permission boundaries",async()=>{
  const db=new PGlite();
  try {
    const fixture=(await read("scripts/p0_lifecycle_security_fixture.sql")).replace(/^\\set.*$/gm,"");
    const parentSource=await read("supabase/migrations/20261210000100_jira126_operation_reconciliation.sql");
    const parent=parentSource.slice(parentSource.indexOf("create or replace function public.reconcile_rental_parent_after_operation_v1"),parentSource.indexOf("create or replace function public.log_rental_operation_activity"));
    const paymentSource=await read("supabase/migrations/20260724000700_epic_6_checkpoint_9_online_payments.sql");
    const payment=paymentSource.slice(paymentSource.indexOf("create or replace function public.reconcile_invoice_online_payment"),paymentSource.indexOf("commit;"));
    const migration=await read("supabase/migrations/20261217020000_p0_rpc_security_hotfix.sql");
    const behavioral=(await read("scripts/p0_lifecycle_security_behavioral.sql")).replace(/^\\set.*$/gm,"");
    await db.exec(fixture);
    await db.exec(parent);
    await db.exec(payment);
    await db.exec(migration);
    await db.exec(behavioral);
  } finally { await db.close(); }
});
