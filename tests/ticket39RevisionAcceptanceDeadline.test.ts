import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

test("revision acceptance deadline follows the immutable preview deadline",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create table public.booking_amendment_revisions(id integer primary key,preview_expires_at timestamptz not null)");
  await db.exec(await readFile(new URL("../supabase/migrations/20261216224600_jira39_revision_acceptance_deadline.sql",import.meta.url),"utf8"));
  const result=await db.query<{same:boolean}>("insert into public.booking_amendment_revisions(id,preview_expires_at) values(1,now()+interval '15 minutes') returning acceptance_expires_at=preview_expires_at as same");
  assert.equal(result.rows[0].same,true);
  await assert.rejects(db.query("update public.booking_amendment_revisions set acceptance_expires_at=now()+interval '1 day' where id=1"),/can only be updated to DEFAULT/);
 }finally{await db.close();}
});
