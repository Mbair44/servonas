import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

test("financial revision status correction permits only the guarded commit states",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create table public.booking_amendment_revisions(id integer primary key,status text not null constraint booking_amendment_revisions_status_check check(status in ('draft','ready_to_commit')))");
  await db.exec(await readFile(new URL("../supabase/migrations/20261217000123_jira39_financial_revision_statuses.sql",import.meta.url),"utf8"));
  await db.exec("insert into public.booking_amendment_revisions values(1,'ready_to_commit')");
  await db.exec("update public.booking_amendment_revisions set status='committing' where id=1");
  await db.exec("update public.booking_amendment_revisions set status='committed' where id=1");
  const row=await db.query<{status:string}>("select status from public.booking_amendment_revisions where id=1");
  assert.equal(row.rows[0].status,"committed");
  await assert.rejects(db.exec("update public.booking_amendment_revisions set status='unreviewed' where id=1"),/check constraint/);
 }finally{await db.close();}
});
