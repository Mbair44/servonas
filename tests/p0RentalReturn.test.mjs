import test from "node:test";
import { readFile } from "node:fs/promises";
const {PGlite}=await import(process.env.PGLITE_MODULE_PATH || "@electric-sql/pglite");
const read=p=>readFile(new URL("../"+p,import.meta.url),"utf8");
test("rental return custody and inventory capacity",async()=>{
 const db=new PGlite();
 try {
  for(const p of ["scripts/p0_rental_return_fixture.sql","supabase/migrations/20261217050000_p0_rental_return_custody.sql","scripts/p0_rental_return_behavioral.sql"]) await db.exec(await read(p));
 } finally {await db.close();}
});
