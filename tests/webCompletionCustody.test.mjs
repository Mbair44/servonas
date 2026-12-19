import test from "node:test";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {pgcrypto} from "@electric-sql/pglite/contrib/pgcrypto";

const read=path=>readFile(new URL(`../${path}`,import.meta.url),"utf8");
test("isolated workflow, assigned technician and rental custody regression",async()=>{
  const db=new PGlite({extensions:{pgcrypto}});
  try{
    for(const path of ["scripts/p0_rental_return_fixture.sql","supabase/migrations/20261217050000_p0_rental_return_custody.sql","scripts/job_workflow_fixture.sql"])
      await db.exec(await read(path));
    const readiness=await read("supabase/migrations/20261212190000_jira126_pickup_resource_readiness.sql");
    for(const name of ["rental_pickup_checklist_ready","rental_job_completion_ready"]){
      const start=readiness.indexOf(`create or replace function public.${name}`);
      const end=readiness.indexOf(`revoke all on function public.${name}`,start);
      if(start<0||end<0)throw new Error(`Missing fixture function ${name}`);
      await db.exec(readiness.slice(start,end));
    }
    await db.exec(await read("supabase/migrations/20261219223745_configurable_job_workflow.sql"));
    let behavior=(await read("scripts/job_workflow_behavioral.sql")).replace(/^\\set.*$/gm,"");
    behavior=behavior.replace("set local role authenticated;",()=>`
      insert into business_members values(md5('tenant')::uuid,md5('owner')::uuid,'owner');
      insert into jobs(id,business_id,status) values(md5('owner-job')::uuid,md5('tenant')::uuid,'dispatched');
      set local role authenticated;
      select set_config('request.jwt.claim.sub',md5('owner')::uuid::text,true);
      do $$begin
        if public.job_workflow_enforced(md5('tenant')::uuid) then raise exception 'Default owner policy enabled'; end if;
      end$$;
      update jobs set status='completed' where id=md5('owner-job')::uuid;
    `);
    behavior=behavior.replace("rollback;",()=>`
      update business_job_workflow_settings set enforced_roles=array['admin','technician'] where business_id=md5('tenant')::uuid;
      insert into jobs(id,business_id,status) values(md5('admin-enforced')::uuid,md5('tenant')::uuid,'dispatched');
      set local role authenticated;
      select set_config('request.jwt.claim.sub',md5('admin')::uuid::text,true);
      do $$begin
        if not public.job_workflow_enforced(md5('tenant')::uuid) then raise exception 'Admin policy missing'; end if;
        begin
          update jobs set status='completed' where id=md5('admin-enforced')::uuid;
          raise exception 'Admin enforcement bypass';
        exception when check_violation then null; end;
      end$$;
      reset role;
      rollback;
    `);
    await db.exec(behavior);
  }finally{await db.close();}
});
