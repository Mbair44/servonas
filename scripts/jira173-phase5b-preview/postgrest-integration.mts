// Optional local integration harness. See the review README for external tool paths.
import {PGlite} from "@electric-sql/pglite";
import {createClient} from "@supabase/supabase-js";
import {createHmac} from "node:crypto";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import bookingList from "../../lib/mobileBookingList.ts";
import mobileApi from "../../lib/mobileApi.ts";
const {readMobileBookingList,parseBookingListFilters}=bookingList;
const {mobileCapabilitiesFor}=mobileApi;

const bridge=process.env.JIRA173_PGLITE_SOCKET_MODULE,executable=process.env.JIRA173_POSTGREST;
if(!bridge||!executable)throw Error("Set the two local integration tool paths.");
const {PGLiteSocketServer}=await import(pathToFileURL(bridge).href);
const db=await PGlite.create();
const socket=new PGLiteSocketServer({db,host:"127.0.0.1",port:18973});
const secret="local-fixture-only-secret-0123456789abcdef";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const token=(business:string)=>{
  const head=Buffer.from(JSON.stringify({alg:"HS256",typ:"JWT"})).toString("base64url");
  const body=Buffer.from(JSON.stringify({role:"authenticated",business_id:business})).toString("base64url");
  return head+"."+body+"."+createHmac("sha256",secret).update(head+"."+body).digest("base64url");
};
let processHandle:ReturnType<typeof spawn>|undefined;
try{
  await db.exec(`
    create role authenticated;
    create table businesses(id uuid primary key,name text,timezone text,is_deleted boolean default false);
    create table customers(id uuid primary key,business_id uuid references businesses(id),first_name text,last_name text,company_name text,email text,phone_normalized text);
    create table jobs(id uuid primary key,business_id uuid references businesses(id),job_number bigint);
    create table bookings(id uuid primary key,business_id uuid references businesses(id),booking_number bigint,status text,
      rental_starts_at timestamptz,rental_ends_at timestamptz,rental_date date,event_start_time time,first_name text,last_name text,email text,phone text,
      customer_id uuid references customers(id),job_id uuid references jobs(id),amount_paid_cents int,balance_due_cents int,unique(business_id,id));
    create table inventory_items(id uuid primary key,business_id uuid references businesses(id),name text);
    create table booking_items(id uuid primary key,booking_id uuid references bookings(id),inventory_item_id uuid references inventory_items(id),item_name_snapshot text,created_at timestamptz default now());
    create table technician_profiles(id uuid primary key,business_id uuid references businesses(id),display_name text,unique(business_id,id));
    create table rental_operations(id uuid primary key,business_id uuid,booking_id uuid,operation_type text,status text,starts_at timestamptz,ends_at timestamptz,
      constraint rental_operations_booking_tenant_fk foreign key(business_id,booking_id) references bookings(business_id,id),unique(business_id,id));
    create table rental_operation_assignments(id uuid primary key,business_id uuid,operation_id uuid,technician_id uuid,is_active boolean,
      constraint rental_operation_assignments_tenant_fk foreign key(business_id,operation_id) references rental_operations(business_id,id),
      constraint rental_operation_assignments_technician_fk foreign key(business_id,technician_id) references technician_profiles(business_id,id));
    alter table bookings enable row level security;
    create policy tenant_read on bookings for select to authenticated using
      (business_id=(current_setting('request.jwt.claims',true)::jsonb->>'business_id')::uuid);
    grant usage on schema public to authenticated;
    grant select on all tables in schema public to authenticated;
    insert into businesses values ('${id(1)}','Example','America/New_York',false),('${id(2)}','Other','UTC',false);
    insert into customers values ('${id(3)}','${id(1)}','Taylor','Example',null,'taylor@example.com','+16025551234'),
      ('${id(4)}','${id(2)}','Private','Other',null,'other@example.com','+16025550000');
    insert into jobs values ('${id(5)}','${id(1)}',456);
    insert into bookings values
      ('${id(10)}','${id(1)}',100,'confirmed','2026-03-08 15:00Z','2026-03-09 15:00Z',null,null,null,null,null,null,'${id(3)}','${id(5)}',100,200),
      ('${id(11)}','${id(1)}',101,'paid','2026-03-08 15:00Z','2026-03-08 20:00Z',null,null,null,null,null,null,'${id(3)}',null,300,0),
      ('${id(12)}','${id(1)}',102,'confirmed',null,null,'2026-03-08','11:00','Legacy','Example','legacy@example.com','(602) 555-9876',null,null,0,100),
      ('${id(13)}','${id(2)}',103,'confirmed','2026-03-08 15:00Z','2026-03-08 20:00Z',null,null,null,null,null,null,'${id(4)}',null,0,100);
    insert into inventory_items values ('${id(20)}','${id(1)}','Water Slide');
    insert into booking_items values ('${id(21)}','${id(10)}','${id(20)}','Water Slide');
    insert into technician_profiles values ('${id(30)}','${id(1)}','Alex');
    insert into rental_operations values ('${id(31)}','${id(1)}','${id(10)}','delivery','scheduled','2026-03-08 13:00Z','2026-03-08 14:00Z'),
      ('${id(32)}','${id(1)}','${id(10)}','pickup','scheduled','2026-03-09 14:00Z','2026-03-09 15:00Z');
    insert into rental_operation_assignments values ('${id(33)}','${id(1)}','${id(31)}','${id(30)}',true);
  `);
  await socket.start();
  processHandle=spawn(executable,[],{env:{...process.env,PGRST_DB_URI:"postgresql://postgres@127.0.0.1:18973/postgres",
    PGRST_DB_ANON_ROLE:"authenticated",PGRST_DB_SCHEMAS:"public",PGRST_JWT_SECRET:secret,
    PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"18974",PGRST_DB_POOL:"1",
    PGRST_DB_PREPARED_STATEMENTS:"false",PGRST_DB_CHANNEL_ENABLED:"false",PGRST_DB_CONFIG:"false"},stdio:["ignore","pipe","pipe"]});
  let logs="";
  processHandle.stdout?.on("data",b=>logs+=b.toString());
  processHandle.stderr?.on("data",b=>logs+=b.toString());
  let ready=false;
  for(let i=0;i<100;i++){
    if(processHandle.exitCode!==null)break;
    try{const r=await fetch("http://127.0.0.1:18974/");if(r.ok){ready=true;break;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(!ready)throw Error("PostgREST did not start: "+logs);
  const auth=token(id(1));
  const client=createClient("http://127.0.0.1:18974","fixture-key",{auth:{persistSession:false,autoRefreshToken:false},
    global:{headers:{Authorization:"Bearer "+auth},fetch:(input,init)=>fetch(String(input).replace("/rest/v1/","/"),init)}});
  const workspace=(role:"owner"|"manager")=>({id:id(1),displayName:"Example",membershipRole:role,technicianEligible:false,availableCapabilities:mobileCapabilitiesFor(role,false)});
  const read=(query:string,role:"owner"|"manager"="owner")=>readMobileBookingList({supabase:client,user:{id:"fixture-user"}} as any,workspace(role),parseBookingListFilters(new URLSearchParams(query)));
  const all=await read("range=all");
  assert.deepEqual(all.items.map(x=>x.number).sort((a,b)=>a-b),[100,101,102]);
  assert.equal(all.items.find(x=>x.number===100)?.operations[0].employees[0],"Alex");
  assert.equal(all.items.find(x=>x.number===100)?.operations[1].employees.length,0);
  const otherTenant=await client.from("bookings").select("id").eq("business_id",id(2));
  assert.equal(otherTenant.error,null);
  assert.deepEqual(otherTenant.data,[]);
  for(const q of ["Taylor","taylor@example.com","6025551234","Water Slide","456","100"])
    assert.ok((await read("range=all&q="+encodeURIComponent(q))).items.length>0,q);
  assert.equal((await read("range=all&q=legacy%40example.com")).items[0].number,102);
  assert.equal((await read("range=all&q=6025559876")).items[0].number,102);
  assert.deepEqual((await read("range=custom&from=2026-03-09&to=2026-03-09")).items.map(x=>x.number),[100]);
  assert.equal((await read("range=all&operation=pickup&operationStatus=scheduled&unassigned=true")).items[0].number,100);
  assert.equal((await read("range=all&operation=pickup&unassigned=true")).items[0].number,100);
  assert.equal((await read("range=all&employee="+id(30))).items[0].number,100);
  assert.equal((await read("range=all&payment=partially_paid")).items[0].number,100);
  assert.equal("payment" in (await read("range=all","manager")).items[0],false);
  await assert.rejects(()=>read("range=all&payment=paid","manager"),(e:any)=>e.status===403);
  const collected:number[]=[];let cursor:string|null=null;
  do{const page=await read("range=all&limit=1"+(cursor?"&cursor="+encodeURIComponent(cursor):""));
    collected.push(...page.items.map(x=>x.number));cursor=page.nextCursor;}while(cursor);
  assert.deepEqual(collected,all.items.map(x=>x.number));
  await db.exec(`insert into rental_operations values
    ('${id(34)}','${id(1)}','${id(12)}','pickup','scheduled','2026-03-10 13:00Z','2026-03-10 14:00Z'),
    ('${id(35)}','${id(1)}','${id(11)}','delivery','scheduled','2026-03-11 13:00Z','2026-03-11 14:00Z');`);
  for(const [date,number] of [["2026-03-10",102],["2026-03-11",101]] as const){
    const page=await read(`range=custom&from=${date}&to=${date}&calendarWindow=true`);
    assert.deepEqual(page.items.map(x=>x.number),[number]);
  }
  const calendar=await read("range=custom&from=2026-03-08&to=2026-03-09&calendarWindow=true");
  assert.equal(calendar.items.find(x=>x.number===100)?.operations[0].employeeIds?.[0],id(30));
  assert.equal("payment" in (await read("range=custom&from=2026-03-08&to=2026-03-09&calendarWindow=true","manager")).items[0],false);
  const calendarFilters=parseBookingListFilters(new URLSearchParams("range=custom&from=2026-03-08&to=2026-03-09&calendarWindow=true"));
  const foreign=await readMobileBookingList({supabase:client,user:{id:"fixture-user"}} as any,{...workspace("owner"),id:id(2)},calendarFilters);
  assert.deepEqual(foreign.items,[]);
  await assert.rejects(()=>readMobileBookingList({supabase:client,user:{id:"fixture-user"}} as any,
    {...workspace("owner"),membershipRole:"staff"} as any,calendarFilters),(e:any)=>e.status===403);
  assert.throws(()=>parseBookingListFilters(new URLSearchParams("range=custom&from=2026-01-01&to=2026-04-01&calendarWindow=true")));
  if(process.env.JIRA173_QUERY_PLAN==="1"){
    await db.exec(`create index bookings_business_rental_interval_idx on bookings(business_id,rental_starts_at,rental_ends_at) where rental_starts_at is not null and rental_ends_at is not null;
      create index rental_operations_business_schedule_idx on rental_operations(business_id,starts_at,status);
      create index rental_operations_booking_idx on rental_operations(business_id,booking_id);
      insert into bookings(id,business_id,booking_number,status,rental_starts_at,rental_ends_at)
      select md5('booking'||n)::uuid,'${id(1)}',1000+n,'confirmed',timestamptz '2025-01-01'+(n%730)*interval '1 day',timestamptz '2025-01-01'+(n%730+2)*interval '1 day' from generate_series(1,5000) n;
      insert into rental_operations(id,business_id,booking_id,operation_type,status,starts_at)
      select md5('operation'||n)::uuid,'${id(1)}',md5('booking'||n)::uuid,'delivery','scheduled',timestamptz '2025-01-01'+(n%730)*interval '1 day' from generate_series(1,5000) n;
      analyze bookings; analyze rental_operations;`);
    const plan=await db.query(`explain (analyze,format json) select b.id from bookings b where b.business_id='${id(1)}' and
      ((b.rental_starts_at<'2026-04-01Z' and b.rental_ends_at>'2026-03-01Z') or exists
      (select 1 from rental_operations o where o.business_id=b.business_id and o.booking_id=b.id and o.starts_at>='2026-03-01Z' and o.starts_at<'2026-04-01Z'))
      order by b.rental_starts_at,b.id limit 51`);
    const p=(plan.rows[0] as any)["QUERY PLAN"][0];
    console.log("Synthetic 5,000-booking calendar SQL proxy:",JSON.stringify({planningMs:p["Planning Time"],executionMs:p["Execution Time"],plan:p.Plan["Node Type"],rows:p.Plan["Actual Rows"]}));
  }
  console.log("Local PostgREST integration passed: search, filters, RLS scope, projections and mixed pagination.");
}finally{
  processHandle?.kill();
  await socket.stop().catch(()=>undefined);
  await db.close();
}
