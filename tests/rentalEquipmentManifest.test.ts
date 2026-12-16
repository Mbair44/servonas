import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import * as manifest from "../lib/rentalEquipmentManifest.ts";
import * as electrical from "../lib/electricalOperations.ts";
import { setupServiceSnapshot } from "../lib/rentalSetupService.ts";

type Input = Parameters<typeof manifest.buildRentalEquipmentManifest>[0];
const item = (id: string, quantity: number, name: string | null = null) =>
  ({ id: `line-${id}`, inventory_item_id: id, quantity, item_name_snapshot: name });
const allocation = (listing: string, quantity: number, resource = listing, name: string | null = null) =>
  ({ booking_item_id: `line-${listing}`, listing_inventory_item_id: listing,
    resource_inventory_item_id: resource, quantity, resource_name_snapshot: name });
const listing = (id: string, name: string, quantity: number) => ({ inventoryItemId: id, name, quantity });
const seating = { id: "seating", name: "Seating for 24", quantity: 1,
  components: [listing("tables","Folding tables",4),listing("chairs","Folding chairs",24)] };
const base: Input = {
  items: [], allocations: [], bundle: null, selection: null, accessories: [], photos: new Map(),
  progress: [], taxSnapshot: null, pickupAt: null, editable: true,
};
function build(input: Partial<Input>) {
  return manifest.buildRentalEquipmentManifest({...base,...input});
}
function ready(input: Partial<Input>) {
  const result=build(input);
  assert.equal(result.status,"ready");
  return result;
}
const physical = (result: ReturnType<typeof ready>) => Object.fromEntries(result.rows.map(row => [row.name,row.quantity]));

test("standalone and historical individual inventory uses accepted quantities and names",()=>{
  const input={items:[item("castle",1,"Castle Bounce House")],catalogNames:new Map([["castle","Renamed"]])};
  assert.deepEqual(physical(ready(input)),{"Castle Bounce House":1});
  assert.deepEqual(physical(ready({...input,allocations:[allocation("castle",1,"castle","Castle Bounce House")]})),{"Castle Bounce House":1});
});

test("accepted seating components and standalone rentals combine into 1 bounce house, 6 tables and 30 chairs",()=>{
  const data={
    bundle:{version:2,packages:[seating]},
    selection:{direct:[listing("castle","Castle Bounce House",1),listing("tables","Folding tables",2),listing("chairs","Folding chairs",6)]},
    items:[item("castle",1),item("tables",6),item("chairs",30)],
    allocations:[allocation("castle",1),allocation("tables",6),allocation("chairs",30)],
    catalogNames:new Map([["chairs","Renamed chairs"]]),
  };
  assert.deepEqual(physical(ready(data)),{"Castle Bounce House":1,"Folding chairs":30,"Folding tables":6});
  assert.equal(build({...data,items:[...data.items,item("seating",1)]}).status,"unavailable");
  assert.equal(build({...data,allocations:data.allocations.slice(1)}).status,"unavailable");
});

test("multiple units of different packages expand with shared resources counted once per allocation",()=>{
  const other={id:"other",quantity:1,components:[listing("table-set","Two-table listing",1),listing("chairs","Folding chairs",3)]};
  const data={
    bundle:{version:2,packages:[{...seating,quantity:2},other]},selection:{direct:[]},
    items:[item("tables",8),item("chairs",51),item("table-set",1)],
    allocations:[allocation("tables",8),allocation("chairs",51),allocation("table-set",2,"tables")],
    photos:new Map([["tables","/table.webp"]]),
    catalogNames:new Map([["chairs","Current name"],["tables","Current table name"]]),
  };
  assert.deepEqual(physical(ready(data)),{"Folding chairs":51,"Folding tables":10});
  assert.equal(ready(data).rows.find(row=>row.identifier==="tables")?.imageUrl,"/table.webp");
  assert.equal(build({...data,bundle:{version:2,packages:[{...seating,quantity:5}]}}).status,"unavailable");
  assert.equal(build({...data,allocations:[]}).status,"unavailable");
  assert.equal(ready(data).rows.length,2);
});

test("legacy expanded bundle items and reserved accessories retain their accepted identities",()=>{
  const result=ready({
    bundle:{id:"legacy-package",name:"Package parent"},
    items:[item("tables",2,"Tables")],allocations:[allocation("tables",2)],
    accessories:[
      {kind:"banner",identifier:"banner",quantity:1,name:"Birthday banner",imageUrl:null},
      {kind:"banner",identifier:"banner",quantity:1,name:"Birthday banner",imageUrl:null},
      {kind:"generator",identifier:"generator",quantity:1,name:"Generator",imageUrl:null},
    ],
  });
  assert.deepEqual(physical(result),{"Birthday banner":2,Generator:1,Tables:2});
  assert.equal(build({bundle:{id:"legacy-package"}}).status,"unavailable");
});

test("setup instructions use the accepted quantities and support complimentary and explicit decline",()=>{
  const rule={enabled:true,name:"Furniture placement",description:"Place by the patio.",minimumChargeCents:0,
    pricesByCategory:{Tables:0},productOverrides:{chairs:null}};
  const names=new Map([["chairs","Folding chairs"]]);
  for (const [selected,fee] of [[true,2400],[true,0],[false,0]] as const) {
    const setup=setupServiceSnapshot(rule,{Tables:4,chairs:24},fee,selected);
    const result=manifest.operationalSetup({setupService:setup},names);
    assert.deepEqual(result,{purchased:selected,name:"Furniture placement",instructions:"Place by the patio.",
      equipment:[{key:"Tables",name:"Tables",quantity:4}]});
    assert.doesNotMatch(JSON.stringify(result),/feeCents|pricesByCategory/);
  }
  assert.equal(manifest.operationalSetup({},names),null);
  assert.equal(manifest.operationalSetup({setupService:{selected:false}},names),null);
});

const form = (fields: Record<string,string> = {}) => {
  const data=new FormData();
  for(const [key,value] of Object.entries({booking:"booking",phase:"loading",equipment:"inventory:tables",required:"4",quantity:"2",...fields})) {
    data.set(key,value);
  }
  return data;
};

test("partial loading and pickup progress remain separate and stale observations are ignored",()=>{
  const input={items:[item("tables",4,"Tables")]};
  const loading=manifest.parseRentalManifestProgress(ready(input),form());
  const pickup=manifest.parseRentalManifestProgress(ready(input),form({phase:"pickup",quantity:"3",damaged:"1",notes:"Scuffed top"}));
  assert.deepEqual(loading,{phase:"loading",equipment_key:"inventory:tables",equipment_quantity:4,quantity:2,damaged:0,notes:""});
  assert.deepEqual(pickup,{phase:"pickup",equipment_key:"inventory:tables",equipment_quantity:4,quantity:3,damaged:1,notes:"Scuffed top"});
  if(!loading||!pickup) throw Error("Expected valid observations.");
  const progress=[{...loading,phase:"loading" as const},{...pickup,phase:"pickup" as const}];
  const row=ready({...input,progress}).rows[0];
  assert.equal(row.loading?.quantity,2);
  assert.equal(row.pickup?.quantity,3);
  assert.equal(row.quantity,4);
  assert.equal(ready({items:[item("tables",5,"Tables")],progress}).rows[0].pickup,null);
  for(const invalid of [form({required:"9"}),form({quantity:"5"}),form({quantity:"1.5"}),
    form({phase:"pickup",quantity:"1",damaged:"2",notes:""}),form({equipment:"inventory:other"})]){
    assert.equal(manifest.parseRentalManifestProgress(ready(input),invalid),null);
  }
});

function useModule<T>(path:string, dependencies:Record<string,unknown>):T {
  const exports={};
  runInNewContext(ts.transpileModule(readFileSync(path,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
      ...(path.endsWith("RentalEquipmentManifestSection.tsx") ? {jsx:ts.JsxEmit.ReactJSX} : {})},
  }).outputText,{exports,require:(name:string)=>dependencies[name],URL,console});
  return exports as T;
}

test("production booking detail manifest renders both checklists without identifiers and with images",()=>{
  const section=useModule<typeof import("../components/RentalEquipmentManifestSection")>(
    "components/RentalEquipmentManifestSection.tsx",{"@/lib/rentalEquipmentManifest":manifest,"react/jsx-runtime":jsxRuntime});
  const html=renderToStaticMarkup(section.RentalEquipmentManifestSection({
    manifest:{status:"ready",bookingId:"booking",editable:true,pickupAt:"2034-04-10T19:30:00.000Z",
      setup:null,rows:[{key:"inventory:table-id",identifier:"table-id",name:"Historical tables",catalogName:null,
        quantity:4,imageUrl:"/table.webp",loading:null,pickup:null}]},timeZone:"America/Phoenix",
  }));
  assert.equal((html.match(/src="\/table\.webp"/g) ?? []).length,2);
  assert.doesNotMatch(html,/Equipment ID|table-id/);
  assert.match(html,/Loading checklist/); assert.match(html,/Pickup checklist/);
});

test("completed pickup is read-only while the delivery checklist retains its own phase",()=>{
  const section=useModule<typeof import("../components/RentalEquipmentManifestSection")>(
    "components/RentalEquipmentManifestSection.tsx",{"@/lib/rentalEquipmentManifest":manifest,"react/jsx-runtime":jsxRuntime});
  const html=renderToStaticMarkup(section.RentalEquipmentManifestSection({
    manifest:{status:"ready",bookingId:"booking",editable:true,pickupAt:"2034-04-10T17:30:00.000Z",
      customerRentalEndsAt:"2034-04-10T19:30:00.000Z",closedPhases:["pickup"],setup:null,
      rows:[{key:"inventory:table-id",identifier:"table-id",name:"Tables",catalogName:null,
        quantity:4,imageUrl:null,loading:null,pickup:null}]},
    action:async()=>{},timeZone:"America/Phoenix",
  }));
  assert.match(html,/Operational pickup starts/);
  assert.match(html,/Customer rental ends/);
  assert.match(html,/Save loading/);
  assert.doesNotMatch(html,/Save pickup/);
});

test("authorized persistence reads tenant-scoped observations and writes only checklist progress",async()=>{
  const data: Record<string, Record<string,unknown>[]> = {
    bookings:[{id:"booking",business_id:"tenant",job_id:"job",status:"confirmed",tax_snapshot:null,
      booking_items:[item("tables",4,"Tables")],rental_ends_at:null,booking_bundle_selections:[]}],
    rental_operations:[], booking_inventory_reservations:[], booking_themed_banner_reservations:[], job_addons:[],
    rental_manifest_progress:[],inventory_items:[],
  };
  const db={from(table:string){
    let rows=data[table];
    const query={
      select:()=>query,
      eq:(key:string,value:unknown)=>{rows=rows.filter(row=>row[key]===value);return query;},
      in:()=>query,
      not:(key:string,operator:string,value:unknown)=>{if(operator==="is")rows=rows.filter(row=>row[key]!==value);return query;},
      maybeSingle:async()=>({data:rows[0]??null}),
      then:(resolve:(value:unknown)=>void)=>resolve({data:rows}),
      upsert:async(row:Record<string,unknown>)=>{
        assert.equal(table,"rental_manifest_progress");
        data[table].push(row);
        return {error:null};
      },
    };
    return query;
  }};
  const server=useModule<typeof import("../lib/rentalEquipmentManifestServer")>("lib/rentalEquipmentManifestServer.ts",{
    "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},"./rentalEquipmentManifest":manifest,"./electricalOperations":electrical,"./operationalElectricalServer":{loadOperationalElectrical:async()=>null},
  });
  const scope={businessId:"tenant",jobId:"job",userId:"employee"};
  assert.equal(await server.saveAuthorizedRentalManifestProgress(scope,form()),true);
  assert.equal(await server.saveAuthorizedRentalManifestProgress(scope,form({phase:"pickup",quantity:"3",damaged:"1",notes:"Scuff"})),true);
  assert.equal(await server.saveAuthorizedRentalManifestProgress({...scope,businessId:"other"},form()),false);
  assert.equal(await server.saveAuthorizedRentalManifestProgress({...scope,jobId:"other"},form()),false);
  assert.equal(await server.saveAuthorizedRentalManifestProgress(scope,form({quantity:"5"})),false);
  const result=await server.readAuthorizedRentalManifest(scope);
  assert.equal(result?.status,"ready");
  assert.equal(result.rows[0].loading?.quantity,2);
  assert.equal(result.rows[0].pickup?.quantity,3);
  assert.equal(result.rows[0].quantity,4);
  assert.equal(data.rental_manifest_progress.length,2);
  assert.equal(data.bookings[0].status,"confirmed");
});

test("the technician action verifies assignment before calling checklist persistence",async()=>{
  let assigned=false,writes=0;
  const query={select:()=>query,eq:()=>query,in:()=>query,limit:()=>query,
    maybeSingle:async()=>({data:{id:"job",business_id:"tenant",status:"completed"}}),
    then:(resolve:(value:unknown)=>void)=>resolve({data:[{id:"tech"}]})};
  const db={from:()=>query,auth:{getUser:async()=>({data:{user:{id:"employee"}}})},rpc:async()=>({data:assigned})};
  const action=useModule<typeof import("../app/tech/actions")>("app/tech/actions.ts",{
    "@/lib/supabaseServer":{createSupabaseServerClient:async()=>db},
    "@/lib/rentalEquipmentManifestServer":{saveAuthorizedRentalManifestProgress:async()=>{writes++;return true;}},
    "next/cache":{revalidatePath:()=>{}},
    "next/navigation":{redirect:(path:string)=>{throw Error(path);}},
  });
  await assert.rejects(action.saveTechnicianRentalManifest("job",form()),/Checklist\+access/);
  assert.equal(writes,0);
  assigned=true;
  await assert.rejects(action.saveTechnicianRentalManifest("job",form({phase:"pickup"})),/checklist\+saved/);
  assert.equal(writes,1);
});

test("operation checklist saves navigate back to that operation and reject completed phases",async()=>{
  let status="in_progress",operationType="delivery",writes=0;
  const records:Record<string,Record<string,unknown>>={
    rental_operations:{id:"12600000-0000-4000-8000-000000000091",business_id:"tenant",booking_id:"booking",job_id:"job",operation_type:operationType,status},
    technician_profiles:{id:"technician"},rental_operation_assignments:{id:"assignment"},
  };
  const db={from:(table:string)=>{
    const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:table==="rental_operations"?{...records[table],status,operation_type:operationType}:records[table]})};
    return query;
  },auth:{getUser:async()=>({data:{user:{id:"employee"}}})},rpc:async()=>({data:true,error:null})};
  const action=useModule<typeof import("../app/tech/rental-actions")>("app/tech/rental-actions.ts",{
    "node:crypto":{randomUUID:()=>"request"},
    "next/navigation":{redirect:(path:string)=>{throw Error(path);}},
    "next/cache":{revalidatePath:()=>{}},
    "@/lib/supabaseServer":{createSupabaseServerClient:async()=>db},
    "@/lib/financial/recurringBilling":{processCompletedJobBilling:async()=>({ok:true})},
    "@/lib/communications/rentalLifecycleSms":{sendRentalLifecycleSms:async()=>{}},
    "@/lib/rentalEquipmentManifestServer":{saveAuthorizedRentalManifestProgress:async()=>{writes++;return true;}},
  });
  await assert.rejects(action.saveRentalOperationManifest("12600000-0000-4000-8000-000000000091",form()),/\/tech\/rental-operations\/12600000-0000-4000-8000-000000000091\?success=Loading%20checklist%20saved/);
  assert.equal(writes,1);
  operationType="pickup";
  await assert.rejects(action.saveRentalOperationManifest("12600000-0000-4000-8000-000000000091",form({phase:"pickup"})),/\/tech\/rental-operations\/12600000-0000-4000-8000-000000000091\?success=Pickup%20checklist%20saved/);
  assert.equal(writes,2);
  status="completed";
  await assert.rejects(action.saveRentalOperationManifest("12600000-0000-4000-8000-000000000091",form({phase:"pickup"})),/Checklist\+access\+is\+unavailable/);
  assert.equal(writes,2);
});

test("mobile manifest is opt-in and the existing workspace and assignment checks run first",async()=>{
  class MobileApiError extends Error {
    readonly code:string;
    readonly status:number;
    constructor(code:string,message:string,status:number){super(message);this.code=code;this.status=status;}
  }
  let authorized=false, reads=0;
  const scopedFilters: [string,string][]=[];
  const query={
    select:()=>query,eq:(key:string,value:string)=>{scopedFilters.push([key,value]);return query;},
    order:()=>query,limit:()=>query,then:(resolve:(value:unknown)=>void)=>resolve({data:[]}),
    maybeSingle:async()=>({data:{id:"job",business_id:"tenant",job_number:1,status:"confirmed"}}),
  };
  const route=useModule<typeof import("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route")>(
    "app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts",{
      "@servonas/shared":{jobDetailDataSchema:{parse:(data:unknown)=>data}},
      "@/lib/mobileApi":{
        MobileApiError,newMobileRequestId:()=>"request",createMobileAuthorizationContext:async()=>({supabase:{from:()=>query}}),
        requireMobileWorkspace:(_:unknown,businessId:string)=>{
          if(businessId!=="tenant")throw new MobileApiError("FORBIDDEN","Unknown workspace",403);
          return {membershipRole:"staff"};
        },
        requireMobileJobAssignment:async()=>{
          if(!authorized)throw new MobileApiError("FORBIDDEN","Not assigned",403);
          return {assignmentRole:"primary"};
        },
      },
      "@/lib/mobileApiResponse":{
        mobileSuccess:(data:unknown)=>Response.json(data),
        handleMobileApiError:(error:MobileApiError)=>Response.json({error:error.code},{status:error.status}),
      },
      "@/lib/rentalEquipmentManifestServer":{
        readAuthorizedRentalManifest:async()=>{reads++;return {...ready({items:[item("tables",4,"Tables")]}),bookingId:"booking"};},
      },
    });
  const request=(businessId:string,include=true)=>route.GET(
    new Request(`https://example.test/job${include?"?include=rentalManifest":""}`),
    {params:Promise.resolve({businessId,jobId:"job"})},
  );
  assert.equal((await request("other")).status,403);
  assert.equal((await request("tenant")).status,404);
  assert.equal(reads,0);
  authorized=true;
  assert.equal(Object.hasOwn(await (await request("tenant",false)).json(),"rentalManifest"),false);
  assert.equal(reads,0);
  const result=await (await request("tenant")).json();
  assert.equal(reads,0);
  assert.equal(Object.hasOwn(result,"rentalManifest"),false);
  assert.equal(result.rentalManifest,undefined);
  assert.ok(scopedFilters.some(([key,value])=>key==="business_id"&&value==="tenant"));
});

test("repeated ledger projections do not double a checklist",()=>{
 const row=allocation("mega",1,"mega","Mega");
 assert.deepEqual(physical(ready({items:[item("mega",1,"Mega")],allocations:[row,row]})),{Mega:1});
 assert.equal(build({items:[item("mega",1)],allocations:[row,{...row,quantity:2}]}).status,"unavailable");
});
