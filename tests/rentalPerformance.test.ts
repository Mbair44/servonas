import test from "node:test";
import assert from "node:assert/strict";
import { aggregateRecordedUpsells, rentalPerformanceReport, type RentalReportBooking } from "../lib/rentalPerformance.ts";
import { rentalRecovery } from "../lib/rentalRecovery.ts";
import { setupServiceSnapshot } from "../lib/rentalSetupService.ts";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const setupRule={enabled:true,name:"Setup",description:null,minimumChargeCents:0,pricesByCategory:{Seating:0}};
const setup=(fee:number,selected=true)=>setupServiceSnapshot(setupRule,{Seating:24},fee,selected);
const item=(product:string,name:string,category:string,units:number,gross:number)=>({
 id:`line-${product}`,product,name,category,units,gross,operator:0,bundleWeight:null,resources:[],
});
const castle=item("castle","Castle","Inflatable",1,19500);
const table=item("table","Table","Furniture",4,6000);
const chairs=item("chairs","Chairs","Furniture",24,12000);
const line=(id:string,amountCents:number,discountCents=0,taxCents=0)=>({id,amountCents,discountCents,taxCents});
const mixed:RentalReportBooking={
 id:"booking",total:33400,tax:0,delivery:2500,operator:0,extras:0,discount:0,paid:16700,refunded:0,completed:true,
 items:[castle,table,chairs],
 bundle:{id:null,booked:28500,snapshot:{version:2,packages:[{id:"seating",name:"Seating for 24",quantity:1,unitPriceCents:9000,
  components:[{inventoryItemId:"table",name:"Folding table",quantity:4,standardRetailWeightCents:6000},
   {inventoryItemId:"chairs",name:"Folding chair",quantity:24,standardRetailWeightCents:12000}]}]},
  selection:{direct:[{inventoryItemId:"castle",name:"Accepted castle",quantity:1,unitPriceCents:19500}]}},
 snapshot:{setupService:setup(2400),lines:[line("castle",19500),line("package:seating:table",3000),
   line("package:seating:chairs",6000),line("delivery",2500),line("rental_setup_service",2400)]},
};

test("mixed revenue and partial collections reconcile with the immutable package and setup snapshots",()=>{
 const result=rentalPerformanceReport([mixed]);
 assert.equal(result.totals.rental,28500);
 assert.equal(result.products[0].booked,19500);
 assert.equal(result.packages[0].booked,9000);
 assert.equal(result.packages[0].units,1);
 assert.equal(result.totals.delivery,2500);
 assert.equal(result.setup.revenue,2400);
 assert.equal(result.totals.rental+result.totals.delivery+result.setup.revenue,33400);
 assert.equal(result.components.filter(row=>row.id!=="castle").reduce((sum,row)=>sum+row.booked,0),9000);
 assert.equal(result.totals.collections,14250);
 assert.equal(result.recovery.reduce((sum,row)=>sum+Number(row.direct_cents)+Number(row.package_cents),0),14250);
 assert.equal(result.products[0].name,"Accepted castle");
 assert.equal(result.components.find(row=>row.id==="table")?.name,"Folding table");
 const changed=rentalPerformanceReport([{...mixed,items:mixed.items.map(row=>({...row,name:"Renamed",gross:90000}))}]);
 assert.deepEqual(changed.products,result.products);
 assert.deepEqual(changed.packages,result.packages);
 assert.deepEqual(changed.components,result.components);
});

test("a discounted mixed booking allocates refunds and cash once without counting package units per component",()=>{
 const booking={...mixed,total:32400,discount:1000,paid:32400,refunded:8100,
  snapshot:{...mixed.snapshot,lines:[line("castle",18500,1000),...mixed.snapshot!.lines!.slice(1)]}};
 const result=rentalPerformanceReport([booking,booking]);
 assert.equal(result.products[0].bookings,1);
 assert.equal(result.products[0].discounts,1000);
 assert.equal(result.totals.rental,27500);
 assert.equal(result.totals.refunds,6875);
 assert.equal(result.totals.collections,20625);
 assert.equal(result.packages[0].units,1);
 assert.equal(result.categories.find(row=>row.id==="Furniture")?.bookings,1);
 assert.equal(result.components.reduce((sum,row)=>sum+row.net,0),20625);
});

test("individual and legacy package revenue use accepted totals and distinguish booked and paid",()=>{
 const individual={...mixed,id:"future",bundle:null,items:[castle],paid:0,refunded:0,total:18500,discount:1000,delivery:0,snapshot:null,completed:false};
 const result=rentalPerformanceReport([individual]);
 assert.equal(result.totals.rental,18500);
 assert.equal(result.products[0].discounts,1000);
 assert.equal(result.totals.collections,0);
 assert.equal(result.recovery[0].units,0);
 const legacy={...individual,id:"legacy",total:9000,paid:9000,discount:0,items:[table,chairs],
  bundle:{id:"legacy-package",booked:9000,snapshot:{name:"Historical seating"},selection:{}}};
 assert.equal(rentalPerformanceReport([legacy]).packages[0].booked,9000);
 assert.equal(rentalPerformanceReport([legacy]).products.length,0);
});

test("tax inclusive rental revenue excludes tax and recovery excludes delivery and setup",()=>{
 const report=rentalPerformanceReport([{...mixed,total:36740,tax:3340,paid:36740,delivery:2750,
  bundle:null,items:[{...castle,gross:31350}],
  snapshot:{settings:{displayMode:"inclusive"},setupService:setup(2640),lines:[
   line("castle",31350,0,2850),line("delivery",2750,0,250),line("rental_setup_service",2640,0,240),
  ]},
 }]);
 assert.equal(report.totals.rental,28500);
 assert.equal(report.totals.delivery,2500);
 assert.equal(report.totals.collections,28500);
 const furniture=rentalPerformanceReport([mixed]).recovery.find(row=>row.item_id==="table")!;
 assert.deepEqual(rentalRecovery(2000,Number(furniture.package_cents),500),{remaining:500,percent:75,cycles:1});
});

test("setup conversion counts complimentary purchases and excludes missing and legacy eligibility",()=>{
 const legacy={name:"Legacy",description:null,feeCents:50,quantities:{Seating:1},pricesByCategory:{Seating:50},productOverrides:{},minimumChargeCents:0};
 const bookings=Array.from({length:25},(_,index)=>({...mixed,id:String(index),
  snapshot:{...mixed.snapshot,setupService:index<10?setup(index<2?0:2400):setup(0,false)}}));
 const result=rentalPerformanceReport([...bookings,{...mixed,id:"missing",snapshot:null},{...mixed,id:"legacy",snapshot:{...mixed.snapshot,setupService:legacy}}]).setup;
 assert.equal(result.conversion,.4);
 assert.equal(result.knownPurchased,10);
 assert.equal(result.purchased,11);
 assert.equal(result.complimentary,2);
 assert.equal(result.declined,15);
 assert.equal(result.revenue,8*2400+50);
 assert.equal(result.average,1750);
});

test("category attachment counts a booking once, including package components",()=>{
 const bookings=Array.from({length:100},(_,index)=>index<32?{...mixed,id:String(index)}:{
  ...mixed,id:String(index),bundle:null,total:19500,delivery:0,items:[castle],snapshot:{lines:[line("castle",19500)]},
 });
 const result=rentalPerformanceReport([...bookings,bookings[0]],{base:"Inflatable",attachment:"Furniture"});
 assert.deepEqual(result.attachment,{eligible:100,attached:32});
});

test("recorded offer attribution deduplicates views, checkout starts, sales and completed bookings",()=>{
 const a={offer:"a",booking:"booking",viewed:true,selected:true,completed:true,revenue:2400};
 const b={offer:"b",booking:"booking",viewed:true,selected:false,completed:true,revenue:300};
 assert.deepEqual(aggregateRecordedUpsells([a,a,b,{...a,revenue:0}]),{
  views:2,selections:1,completedBookings:1,revenue:2700,removals:null,packageRecommendations:null,
 });
});

test("unauthorized reporting is rejected before either database read and requests remain tenant scoped",async()=>{
 const calls: {name:string;args:{p_business_id:string}}[]=[];
 const db={rpc:(name:string,args:{p_business_id:string})=>{
  calls.push({name,args});
  return {order:()=>({range:async()=>({data:[]})})};
 }};
 const dependencies:Record<string,unknown>={
  "@/lib/access":{canManageCustomers:(role:string)=>role==="manager"},
  "@/lib/acquisitionReporting":{acquisitionDateRange:()=>({from:"2026-12-01T00:00:00Z",to:"2026-12-02T00:00:00Z"})},
  "@/lib/bookingTime":{dateInTimeZone:()=>"2026-12-01"},
  "./rentalPerformance":{rentalPerformanceReport,aggregateRecordedUpsells},
 };
 const exports={} as typeof import("../lib/rentalPerformanceServer");
 runInNewContext(ts.transpileModule(readFileSync("lib/rentalPerformanceServer.ts","utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS},
 }).outputText,{exports,require:(name:string)=>dependencies[name]});
 assert.equal(await exports.loadRentalPerformance(db as never,"tenant","staff","UTC",{},true),null);
 assert.equal(calls.length,0);
 assert.ok(await exports.loadRentalPerformance(db as never,"tenant","manager","UTC",{},true));
 assert.equal(calls.length,2);
 assert.ok(calls.every(call=>call.args.p_business_id==="tenant"));
});

test("proportional fallback uses saved component weights, and shared physical recovery is consolidated",()=>{
 const box={id:"shared",name:"Shared physical resource",units:4,weight:1};
 const fallback={...mixed,paid:99999,
  items:[castle,{...table,resources:[box]},{...chairs,resources:[{...box,units:24}]}],
  snapshot:{...mixed.snapshot,lines:[line("castle",19500),line("delivery",2500)]}};
 const result=rentalPerformanceReport([fallback]);
 assert.deepEqual(result.packages.map(row=>row.booked),[9000]);
 assert.equal(result.components.find(row=>row.id==="table")?.booked,3000);
 assert.equal(result.components.find(row=>row.id==="chairs")?.booked,6000);
 const recovery=result.recovery.find(row=>row.item_id==="shared");
 assert.equal(recovery?.bookings,1);
 assert.equal(recovery?.units,28);
 assert.equal(recovery?.package_cents,9000);
 assert.equal(result.totals.collections,28500);
});
