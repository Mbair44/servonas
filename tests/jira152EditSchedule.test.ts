import test from "node:test";
import assert from "node:assert/strict";
import {compareJobEditSchedule,type JobScheduleSnapshot} from "../lib/jobs/editSchedule";

const stored:JobScheduleSnapshot={
  starts_at:"2025-01-10T03:15:37.123Z", ends_at:"2025-01-10T04:15:37.123Z",
  arrival_window_start:null,arrival_window_end:null,schedule_commitment:"fixed",
};
const submitted:{starts_at:Date|null;ends_at:Date|null;arrival_window_start:Date|null;arrival_window_end:Date|null;schedule_commitment:string}={
  starts_at:new Date("2025-01-10T03:15:00Z"),ends_at:new Date("2025-01-10T04:15:00Z"),
  arrival_window_start:null,arrival_window_end:null,schedule_commitment:"fixed",
};
test("historical jobs retain their original instants and skip availability checks",()=>{
  const result=compareJobEditSchedule(stored,submitted,["primary","second"],["primary","second"],"America/Phoenix");
  assert.equal(result.needsAvailabilityCheck,false);
  assert.equal(result.values.starts_at,stored.starts_at);
  assert.equal(result.values.ends_at,stored.ends_at);
});
test("new bookings and genuine time, window, commitment or assignment changes require checks",()=>{
  const compare=(schedule=submitted,ids=["primary"])=>compareJobEditSchedule(stored,schedule,["primary"],ids,"America/Phoenix");
  assert.equal(compareJobEditSchedule(undefined,submitted,[],[],"America/Phoenix").needsAvailabilityCheck,true);
  assert.equal(compare({...submitted,starts_at:new Date("2025-01-10T03:16:00Z")}).scheduleChanged,true);
  assert.equal(compare({...submitted,arrival_window_start:submitted.starts_at,arrival_window_end:submitted.ends_at}).scheduleChanged,true);
  assert.equal(compare({...submitted,schedule_commitment:"flexible"}).scheduleChanged,true);
  assert.equal(compare(submitted,["other"]).assignmentChanged,true);
  assert.equal(compare(submitted,[]).assignmentChanged,true);
});
test("assignment order only matters when the primary changes",()=>{
  assert.equal(compareJobEditSchedule(stored,submitted,["a","b","c"],["a","c","b"],"America/Phoenix").assignmentChanged,false);
  assert.equal(compareJobEditSchedule(stored,submitted,["a","b"],["b","a"],"America/Phoenix").assignmentChanged,true);
});
test("unchanged ambiguous daylight-saving minutes retain the original instant",()=>{
  const original={...stored,starts_at:"2025-11-02T06:30:45Z",ends_at:"2025-11-02T07:30:45Z"};
  const input={...submitted,starts_at:new Date("2025-11-02T05:30:00Z"),ends_at:new Date("2025-11-02T07:30:00Z")};
  const result=compareJobEditSchedule(original,input,[],[],"America/New_York");
  assert.equal(result.needsAvailabilityCheck,false);
  assert.equal(result.values.starts_at,original.starts_at);
});

import {checkChangedJobSchedule} from "../lib/jobScheduling";

test("unchanged historical completion makes no availability queries; real changes still reject closed hours",async()=>{
  const tables:string[]=[];
  const db={from(table:string){
    tables.push(table);
    const result={data:[],error:null};
    const query:any={};
    for(const method of ["select","eq","lte","gte","lt","gt","limit","maybeSingle"])
      query[method]=()=>query;
    query.then=(resolve:(value:unknown)=>unknown)=>Promise.resolve(result).then(resolve);
    return query;
  }};
  const schedule={
    supabase:db as any,businessId:"tenant-a",timeZone:"America/Phoenix",
    startsAt:submitted.starts_at,endsAt:submitted.ends_at,
    arrivalWindowStart:null,arrivalWindowEnd:null,technicianIds:["primary"],
    scheduleCommitment:"fixed",excludeJobId:"job",
  };
  const unchanged=compareJobEditSchedule(stored,submitted,["primary"],["primary"],schedule.timeZone);
  assert.equal(await checkChangedJobSchedule({...schedule,needsAvailabilityCheck:unchanged.needsAvailabilityCheck}),null);
  assert.equal(tables.length,0);
  const changed=compareJobEditSchedule(stored,{...submitted,starts_at:new Date("2025-01-10T03:16:00Z")},["primary"],["primary"],schedule.timeZone);
  const result=await checkChangedJobSchedule({...schedule,needsAvailabilityCheck:changed.needsAvailabilityCheck});
  assert.equal(result?.code,"BUSINESS_CLOSED");
  assert.ok(tables.includes("booking_availability"));
  tables.length=0;
  const unassigned=await checkChangedJobSchedule({...schedule,technicianIds:[],needsAvailabilityCheck:true});
  assert.equal(unassigned?.code,"BUSINESS_CLOSED");
  assert.ok(tables.includes("booking_blackouts"));
});

test("tenant-scoped availability checks remain active for assignment changes",async()=>{
  const filters:Array<[string,string,unknown]>=[];
  const db={from(table:string){
    const query:any={};
    for(const method of ["select","eq","lte","gte","lt","gt","limit","maybeSingle"])
      query[method]=(key:string,value:unknown)=>{if(method==="eq")filters.push([table,key,value]);return query;};
    query.then=(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:[],error:null}).then(resolve);
    return query;
  }};
  const decision=compareJobEditSchedule(stored,submitted,["primary"],["other"],"America/Phoenix");
  const result=await checkChangedJobSchedule({
    supabase:db as any,businessId:"tenant-a",timeZone:"America/Phoenix",
    startsAt:submitted.starts_at,endsAt:submitted.ends_at,technicianIds:["other"],
    scheduleCommitment:"fixed",needsAvailabilityCheck:decision.needsAvailabilityCheck,excludeJobId:"job",
  });
  assert.equal(result?.code,"BUSINESS_CLOSED");
  for(const table of ["booking_availability","booking_blackouts","technician_profiles","technician_time_off"])
    assert.ok(filters.some(([name,key,value])=>name===table&&key==="business_id"&&value==="tenant-a"));
});
