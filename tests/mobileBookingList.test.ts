import test from "node:test";
import assert from "node:assert/strict";
import {mobileCapabilitiesFor,projectMobileWorkspaces,requireMobileWorkspace,MobileApiError} from "../lib/mobileApi";
import {bookingRange,bookingSearchTerm,bookingPayment,bookingCursorScope,encodeBookingCursor,decodeBookingCursor,parseBookingListFilters,projectBookingListItem,readMobileBookingList} from "../lib/mobileBookingList";
import {bookingListItemSchema} from "../packages/shared/src/mobile-api/bookingList";

const id="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002";
const filters=(q="")=>parseBookingListFilters(new URLSearchParams(q));
const workspace=(role:"owner"|"admin"|"manager"|"staff")=>({id,displayName:"Example",membershipRole:role,technicianEligible:false,availableCapabilities:mobileCapabilitiesFor(role,false)});
const row={id,booking_number:123,status:"confirmed",rental_starts_at:"2026-03-08T09:30:00+00:00",rental_ends_at:"2026-03-09T09:30:00+00:00",job_id:other,
  customer:{first_name:"Taylor",last_name:"Example"},job:{job_number:45},items:[{id:"a",item_name_snapshot:"Bounce house"},{id:"b",inventory:{name:"Blower"}}],
  amount_paid_cents:100,balance_due_cents:200,operations:[{operation_type:"delivery",status:"scheduled",starts_at:null,ends_at:null,assignments:[{is_active:true,technician:{display_name:"Alex"}},{is_active:false,technician:{display_name:"Old"}}]},
    {operation_type:"pickup",status:"scheduled",starts_at:null,ends_at:null,assignments:[]}]};

test("filters validate dates, bounds, states and boolean values",()=>{
  assert.equal(filters().range,"upcoming");
  assert.equal(filters("range=custom&from=2026-03-08&to=2026-03-09&unassigned=true").unassigned,true);
  for(const q of ["range=custom&from=2026-03-09&to=2026-03-08","range=custom&from=2026-02-30&to=2026-03-08","limit=51","status=scheduled","unassigned=1","employee=bad"])
    assert.throws(()=>filters(q),(e:any)=>e.status===400);
});
test("business midnight respects daylight saving changes and multi-day start grouping",()=>{
  const now=new Date("2026-03-08T18:00:00Z");
  assert.deepEqual(bookingRange(filters("range=today"),"America/New_York",now),{start:"2026-03-08T05:00:00.000Z",end:"2026-03-09T04:00:00.000Z",ascending:true});
  assert.equal(bookingRange(filters("range=custom&from=2026-03-08&to=2026-03-09"),"America/New_York",now).end,"2026-03-10T04:00:00.000Z");
  assert.equal(bookingRange(filters("range=past"),"America/New_York",now).ascending,false);
});
test("cursor binds tenant, user, role capability and filters, preserving timestamp precision",()=>{
  const f=filters("q=Taylor"),scope=bookingCursorScope(f,id,"user",true,"UTC");
  const cursor=encodeBookingCursor("2026-03-08T09:30:00.123456+00:00",id,scope);
  assert.equal(decodeBookingCursor(cursor,scope).startsAt,"2026-03-08T09:30:00.123456+00:00");
  for(const changed of [bookingCursorScope(f,other,"user",true,"UTC"),bookingCursorScope(f,id,"other",true,"UTC"),bookingCursorScope(f,id,"user",false,"UTC"),bookingCursorScope(filters("q=Other"),id,"user",true,"UTC")])
    assert.throws(()=>decodeBookingCursor(cursor,changed));
  assert.throws(()=>decodeBookingCursor("bad",scope));
});
test("projection keeps independent operations and omits financial fields for managers",()=>{
  const restricted=projectBookingListItem(row,false),allowed=projectBookingListItem(row,true);
  assert.equal("payment" in restricted,false);
  assert.equal(allowed.payment,"partially_paid");
  assert.deepEqual(restricted.operations.map(o=>[o.type,o.employees]),[["delivery",["Alex"]],["pickup",[]]]);
  assert.equal(restricted.additionalProducts,1);
  assert.equal(bookingListItemSchema.safeParse(restricted).success,true);
  assert.equal(bookingPayment({...row,status:"refunded"}),"refunded");
});
test("search normalizes reserved punctuation without losing email or phone digits",()=>{
  assert.equal(bookingSearchTerm("(602) 555-1234"),"602 555-1234");
  assert.equal(bookingSearchTerm("a_b@example.com"),"a_b@example.com");
  assert.equal(bookingSearchTerm("x),or(status.eq.paid)"),"x or status.eq.paid");
});
function fakeContext(role:"owner"|"admin"|"manager"|"staff",rows:any[]=[row],legacyRows:any[]=[]){
  const calls:{table:string;method:string;args:any[]}[]=[];
  const supabase={from(table:string){
    let legacy=false,after:string|null=null,limit=Infinity;
    const proxy:any=new Proxy({}, {get(_target,key:string){
      if(key==="then")return (resolve:any)=>resolve({data:legacy?legacyRows.filter(r=>!after||r.id>after).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,limit):rows,error:null});
      return (...args:any[])=>{if(key==="is"&&args[0]==="rental_starts_at")legacy=true;if(key==="gt"&&args[0]==="id")after=args[1];if(key==="limit")limit=args[0];calls.push({table,method:key,args});return key==="maybeSingle"?Promise.resolve({data:{id,name:"Example",timezone:"UTC"},error:null}):proxy;};
    }});return proxy;
  }};
  return {context:{user:{id:"user"},supabase} as any,workspace:workspace(role),calls};
}
test("read model rejects staff and restricted payment filters before querying",async()=>{
  for(const role of ["staff","manager"] as const){
    const f=fakeContext(role);
    await assert.rejects(()=>readMobileBookingList(f.context,f.workspace,filters("payment=paid")),(e:any)=>e.status===403);
    assert.equal(f.calls.length,0);
  }
  const f=fakeContext("staff");
  await assert.rejects(()=>readMobileBookingList(f.context,f.workspace,filters()),(e:any)=>e.status===403);
});
test("owner/admin and manager reads use tenant filters and distinct financial projections",async()=>{
  for(const role of ["owner","admin","manager"] as const){
    const f=fakeContext(role);
    const page=await readMobileBookingList(f.context,f.workspace,filters("range=all&q=123&operation=pickup&unassigned=true&limit=1"));
    const select=f.calls.find(c=>c.table===(role==="manager"?"operational_bookings":"jira127_financial_bookings")&&c.method==="select")!.args[0] as string;
    assert.equal(select.includes("amount_paid_cents"),role!=="manager");
    assert.ok(f.calls.some(c=>c.method==="eq"&&c.args[0]==="business_id"&&c.args[1]===id));
    assert.ok(f.calls.some(c=>c.method==="eq"&&c.args[0]==="op_filter.operation_type"&&c.args[1]==="pickup"));
    assert.equal(page.financialAccess,role!=="manager");
  }
});
test("keyset pagination uses the unique id tie-breaker and never reports capped totals",async()=>{
  const f=fakeContext("owner",[row,{...row,id:other}]);
  const first=await readMobileBookingList(f.context,f.workspace,filters("range=all&limit=1"));
  assert.ok(first.nextCursor);
  await readMobileBookingList(f.context,f.workspace,{...filters("range=all&limit=1"),cursor:first.nextCursor!});
  assert.ok(f.calls.some(c=>c.method==="or"&&String(c.args[0]).includes("id.gt."+id)));
  assert.equal("total" in first,false);
});
test("revoked and cross-tenant users cannot resolve a workspace",()=>{
  const projected=projectMobileWorkspaces([{business_id:id,user_id:"other",role:"owner",businesses:{id,name:"Other"}}],[],[],"user");
  const context={workspaces:projected.workspaces} as any;
  assert.throws(()=>requireMobileWorkspace(context,id),(e:any)=>e instanceof MobileApiError&&e.status===403);
  assert.throws(()=>requireMobileWorkspace({workspaces:[workspace("owner")]} as any,other),(e:any)=>e.status===403);
});

test("production booking projections use item dates and customer names",async()=>{
  const f=fakeContext("owner",[]);
  await readMobileBookingList(f.context,f.workspace,filters("range=all&q=123"));
  const selects=f.calls.filter(c=>c.table==="jira127_financial_bookings"&&c.method==="select");
  assert.ok(selects.length>=2);
  for(const call of selects){
    const projection=String(call.args[0]);
    assert.equal(projection.split(",").slice(0,7).some(c=>["rental_date","first_name","last_name"].includes(c)),false);
    assert.match(projection,/items:booking_items!booking_id\(id,created_at,rental_date,/);
  }
  assert.equal(f.calls.some(c=>["order","is","not","gte","lt"].includes(c.method)&&c.args[0]==="rental_date"),false);
});
test("legacy dates, calendar operations and cursors use authoritative item dates",async()=>{
  const legacy=[
    {...row,id,rental_starts_at:null,event_start_time:"09:30:00",items:[{rental_date:"2026-03-08"},{rental_date:"2026-03-10"}]},
    {...row,id:other,rental_starts_at:null,event_start_time:"10:00:00",items:[{rental_date:"2026-03-09"}]},
    {...row,id:"00000000-0000-4000-8000-000000000003",rental_starts_at:null,items:[{rental_date:"2026-02-01"}],
      operations:[{operation_type:"pickup",status:"scheduled",starts_at:"2026-03-09T12:00:00Z",ends_at:null,assignments:[]}]}
  ];
  const f=fakeContext("owner",[],legacy);
  const base=filters("range=custom&from=2026-03-08&to=2026-03-09&calendarWindow=true&limit=1");
  const first=await readMobileBookingList(f.context,f.workspace,base);
  assert.equal(first.items[0].number,123);
  assert.ok(first.nextCursor);
  const second=await readMobileBookingList(f.context,f.workspace,{...base,cursor:first.nextCursor!});
  const third=await readMobileBookingList(f.context,f.workspace,{...base,cursor:second.nextCursor!});
  assert.deepEqual([first.items[0].id,second.items[0].id,third.items[0].id],["00000000-0000-4000-8000-000000000003",id,other]);
  assert.equal(third.nextCursor,null);
});
test("legacy pagination scans bounded keyset batches and preserves chronological order",async()=>{
  const legacy=Array.from({length:601},(_,i)=>({...row,id:`00000000-0000-4000-8000-${String(i+1).padStart(12,"0")}`,
    rental_starts_at:null,event_start_time:"09:00:00",items:[{rental_date:i===600?"2026-01-01":"2026-02-01"}]}));
  const f=fakeContext("owner",[],legacy),base=filters("range=all&limit=2");
  const first=await readMobileBookingList(f.context,f.workspace,base);
  assert.equal(first.items[0].id,legacy[600].id);
  assert.ok(first.nextCursor);
  const second=await readMobileBookingList(f.context,f.workspace,{...base,cursor:first.nextCursor!});
  assert.equal(second.items[0].id,legacy[1].id);
  assert.ok(f.calls.some(c=>c.method==="gt"&&c.args[0]==="id"));
  assert.ok(f.calls.filter(c=>c.method==="limit").every(c=>c.args[0]<=250));
});
