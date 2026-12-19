import {PGlite} from "@electric-sql/pglite";
import {pgcrypto} from "@electric-sql/pglite/contrib/pgcrypto";
import {readFileSync} from "node:fs";

// Disposable PostgreSQL in WASM; no project credentials are used.
const db=new PGlite({extensions:{pgcrypto}});
const read=path=>readFileSync(path,"utf8").split("\n").filter(line=>!line.startsWith(String.fromCharCode(92))).join("\n");
const readiness=read("supabase/migrations/20261212190000_jira126_pickup_resource_readiness.sql");
const definition=name=>{
 const start=readiness.indexOf(`create or replace function public.${name}(`);
 const end=readiness.indexOf("$$;",start);
 return start<0||end<0?null:readiness.slice(start,end+3);
};
try{
 await db.exec(read("scripts/p0_rental_return_fixture.sql"));
 await db.exec(read("supabase/migrations/20261217050000_p0_rental_return_custody.sql"));
 await db.exec(read("scripts/job_workflow_fixture.sql"));
 for(const name of ["rental_pickup_checklist_ready","rental_job_completion_ready"]){
  const sql=definition(name);
  if(!sql)throw new Error(`Missing ${name}`);
  await db.exec(sql);
 }
 await db.exec(read("supabase/migrations/20261219223745_configurable_job_workflow.sql"));
 await db.exec(read("scripts/job_workflow_behavioral.sql"));
 console.log("Configurable workflow policy and custody checks passed");
}catch(error){
 console.error(error.message,error.code,error.detail??"");
 process.exitCode=1;
}finally{await db.close();}
