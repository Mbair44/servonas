import { readAcceptedRentalSetup } from "./rentalSetupService.ts";
import { allocateBundleRevenue } from "./rentalBundleResolver.ts";
import type { RecoveryRow } from "./rentalRecovery.ts";

type TaxLine = { id: string; amountCents: number; discountCents: number; taxCents: number };
type Item = { id: string; product: string; name: string; category: string | null; categoryFallback?: boolean; units: number;
 gross: number; operator: number; bundleWeight: number | null;
 resources: { id: string; name: string; units: number; weight: number }[] };
type Component = { inventoryItemId: string; name: string; quantity: number; standardRetailWeightCents: number };
type Package = { id: string; name: string; quantity: number; unitPriceCents: number; components: Component[] };
export type RentalReportBooking = {
 id: string; total: number; tax: number; delivery: number; operator: number; extras: number; discount: number;
 paid: number; refunded: number; completed: boolean; items: Item[];
 bundle: { id: string | null; booked: number; snapshot: { version?: number; name?: string; packages?: Package[] };
   selection: { direct?: { inventoryItemId: string; quantity: number; name: string; unitPriceCents: number }[] } } | null;
 snapshot: { lines?: TaxLine[]; settings?: { displayMode?: string }; setupService?: unknown } | null;
};
type Part = { name?: string; key: string; product: string; packageId: string | null; gross: number; discount: number; booked: number; units: number };
type Metrics = { id: string; name: string; bookings: number; paidBookings: number; units: number; booked: number; discounts: number; refunds: number; net: number; collected: number };
const cents = (n: number) => Number.isSafeInteger(n) && n > 0 ? n : 0;
function portion(value: number, numerator: number, denominator: number) {
 if(denominator<=0)return 0;
 // Monetary shares use integer rounding. Reservation weights may be decimal.
 if(Number.isSafeInteger(value)&&Number.isSafeInteger(numerator)&&Number.isSafeInteger(denominator)){
  const divisor=BigInt(denominator);
  return Number((BigInt(2)*BigInt(value)*BigInt(numerator)+divisor)/(BigInt(2)*divisor));
 }
 return Math.round(value*numerator/denominator);
}

function split(amount: number, weights: number[]) {
 if(!weights.length)return [];
 const weight=weights.reduce((sum,value)=>sum+value,0);
 let cumulative=0,allocated=0;
 return weights.map((value,index)=>{
  cumulative+=value;
  const next=index===weights.length-1?amount:portion(amount,weight?cumulative:index+1,weight||weights.length);
  const result=next-allocated;
  allocated=next;
  return result;
 });
}

function bookingParts(booking: RentalReportBooking, setupFee: number) {
 const taxLines=new Map((Array.isArray(booking.snapshot?.lines)?booking.snapshot.lines:[]).map(line=>[line.id,line]));
 const inclusive=booking.snapshot?.settings?.displayMode==="inclusive";
 const parts: Part[]=[];
 function add(key:string,product:string,packageId:string|null,units:number,gross:number,operator=0,name?:string) {
  const tax=taxLines.get(key);
  const discount=tax?Math.min(portion(cents(tax.discountCents),gross,gross+operator),gross):0;
  const includedRentalTax=inclusive&&tax?portion(cents(tax.taxCents),Math.max(0,gross-discount),tax.amountCents):0;
  const booked=Math.max(0,gross-discount-includedRentalTax);
  parts.push({name,key,product,packageId,gross,discount,booked,units});
 }
 const bundle=booking.bundle;
 if(bundle?.snapshot.version===2){
  if(!Array.isArray(bundle.snapshot.packages)||!bundle.snapshot.packages.length||!Array.isArray(bundle.selection.direct))return null;
  for(const line of bundle.selection.direct) {
   if(!taxLines.has(line.inventoryItemId)&&(booking.discount>0||(inclusive&&booking.tax>0)))return null;
   add(line.inventoryItemId,line.inventoryItemId,null,line.quantity,line.unitPriceCents*line.quantity,0,line.name);
  }
  for(const pack of bundle.snapshot.packages){
   if(!pack.components?.length)return null;
   const total=pack.unitPriceCents*pack.quantity;
   if(!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(pack.quantity)||pack.quantity<=0)return null;
   const accepted=pack.components.map(component=>taxLines.get(`package:${pack.id}:${component.inventoryItemId}`));
   if(accepted.every(line=>!line)){
    if(booking.discount>0||(inclusive&&booking.tax>0)||
       pack.components.some(component=>!Number.isSafeInteger(component.quantity)||component.quantity<=0||
        !Number.isSafeInteger(component.standardRetailWeightCents)||component.standardRetailWeightCents<0))return null;
    const allocations=allocateBundleRevenue(pack.components.map(component=>({
     inventoryItemId:component.inventoryItemId,quantity:component.quantity,
     listUnitPriceCents:component.standardRetailWeightCents/component.quantity,
    })), total);
    for(const component of pack.components){
     const amount=allocations.find(line=>line.inventoryItemId===component.inventoryItemId)!.lineTotalCents;
     add(`package:${pack.id}:${component.inventoryItemId}`,component.inventoryItemId,pack.id,
      component.quantity*pack.quantity,amount,0,component.name);
    }
    continue;
   }
   if(accepted.some(line=>!line)||accepted.reduce((sum,line)=>sum+(line?.amountCents??0)+(line?.discountCents??0),0)!==total)return null;
   pack.components.forEach((component,index)=>{
    const line=accepted[index]!;
    add(line.id,component.inventoryItemId,pack.id,component.quantity*pack.quantity,line.amountCents+line.discountCents,0,component.name);
   });
  }
 }else{
  const packageItems=booking.items.some(item=>item.bundleWeight!==null)
   ?booking.items.filter(item=>item.bundleWeight!==null):booking.items;
  const legacyAllocations=bundle?.id
   ?allocateBundleRevenue(packageItems.map(item=>({inventoryItemId:item.id,quantity:1,listUnitPriceCents:item.bundleWeight??item.gross})),bundle.booked)
   :[];
  const legacyPrice=new Map(legacyAllocations.map(line=>[line.inventoryItemId,line.lineTotalCents]));
  for(const item of booking.items)add(item.product,item.product,legacyPrice.has(item.id)?bundle?.id??null:null,item.units,legacyPrice.get(item.id)??item.gross,item.operator);
  if(parts.some(part=>!taxLines.has(part.key))){
   // Legacy bookings lack line tax and discount evidence. Use the same
   // booking-level rental pool and proportional receipts as inventory recovery.
   const includedNonRentalTax=inclusive?["delivery","rental_setup_service"].reduce(
    (sum,id)=>sum+(taxLines.get(id)?.taxCents??0),0):0;
   const rental=Math.max(0, booking.total-booking.tax-booking.delivery-booking.operator-booking.extras-setupFee+includedNonRentalTax);
   const booked=split(rental,parts.map(part=>part.gross));
   const discounts=split(Math.min(booking.discount,Math.max(0,parts.reduce((sum,part)=>sum+part.gross,0)-rental)),parts.map(part=>part.gross));
   parts.forEach((part,index)=>{part.booked=booked[index];part.discount=discounts[index];});
  }
 }
 return parts;
}

export function rentalPerformanceReport(bookings: RentalReportBooking[], comparison?: { base: string; attachment: string }, productFilter?: { product?: string; category?: string }) {
 const rows={products:new Map<string,Metrics>(),categories:new Map<string,Metrics>(),packages:new Map<string,Metrics>(),components:new Map<string,Metrics>()};
 const recovery=new Map<string,RecoveryRow>();
 const categoryOptions=new Set<string>(), productOptions=new Map<string,string>();
 const setup={revenue:0,purchased:0,declined:0,complimentary:0,knownPurchased:0,average:0,conversion:null as number|null};
 const totals={rental:0,discounts:0,refunds:0,collections:0,delivery:0,setup:0};
 const attachment={eligible:0,attached:0};
 let incomplete=0, inferredCategories=0;
 for(const booking of new Map(bookings.map(booking=>[booking.id,booking])).values()){
  const accepted=readAcceptedRentalSetup(booking.snapshot);
  const fee=accepted?.selected?accepted.feeCents:0;
  const rawSetup=booking.snapshot?.setupService as {offered?:boolean;eligible?:boolean}|undefined;
  if(accepted?.selected){
   setup.purchased++;setup.revenue+=fee;
   if(fee===0)setup.complimentary++;
   if(rawSetup?.eligible===true&&rawSetup.offered!==false)setup.knownPurchased++;
  }else if(accepted?.selected===false)setup.declined++;
  totals.setup+=fee;
  const inclusive=booking.snapshot?.settings?.displayMode==="inclusive";
  const deliveryTax=inclusive&&Array.isArray(booking.snapshot?.lines)?booking.snapshot.lines.find(line=>line.id==="delivery")?.taxCents??0:0;
  totals.delivery+=Math.max(0,booking.delivery-deliveryTax);
  const parts=booking.items.length?bookingParts(booking,fee):null;
  if(!parts?.length){incomplete++;continue;}
  const byId=new Map(booking.items.map(item=>[item.product,item]));
  if(parts.some(part=>!byId.has(part.product))){incomplete++;continue;}
  if(booking.items.some(item=>item.categoryFallback))inferredCategories++;
  const booked=parts.reduce((sum,part)=>sum+part.booked,0);
  const cash=Math.max(0,Math.min(booking.total,booking.paid)-booking.refunded);
  const refunds=split(Math.min(booked,portion(booked,booking.refunded,booking.total)),parts.map(part=>part.booked));
  const collected=split(portion(booked,cash,booking.total),parts.map(part=>part.booked));
  totals.rental+=booked;totals.refunds+=refunds.reduce((a,b)=>a+b,0);
  totals.collections+=collected.reduce((a,b)=>a+b,0);
  totals.discounts+=parts.reduce((sum,part)=>sum+part.discount,0);
  const categories=new Set(booking.items.flatMap(item=>item.category?[item.category]:[]));
  for(const category of categories)categoryOptions.add(category);
  if(comparison && comparison.base!==comparison.attachment && categories.has(comparison.base)){
   attachment.eligible++;
   if(categories.has(comparison.attachment))attachment.attached++;
  }
  const seen=new Set<string>(), paidSeen=new Set<string>(), physicalSeen=new Set<string>();
  function record(kind:keyof typeof rows,id:string,name:string,part:Part,index:number,units=part.units){
   const bucket=rows[kind];
   const row=bucket.get(id)??{id,name,bookings:0,paidBookings:0,units:0,booked:0,discounts:0,refunds:0,collected:0,net:0};
   const token=`${kind}:${id}`;
   if(!seen.has(token)){seen.add(token);row.bookings++;row.units+=units;}else if(kind!=="packages")row.units+=units;
   if(collected[index]>0&&!paidSeen.has(token)){paidSeen.add(token);row.paidBookings++;}
   row.booked+=part.booked;row.discounts+=part.discount;row.refunds+=refunds[index];
   row.net+=part.booked-refunds[index];row.collected+=collected[index];bucket.set(id,row);
  }
  parts.forEach((part,index)=>{
   const item=byId.get(part.product)!;
   productOptions.set(item.product,part.name??item.name);
   if(!part.packageId&&(!productFilter?.product||productFilter.product===item.product)&&(!productFilter?.category||productFilter.category===item.category))
    record("products",item.product,part.name??item.name,part,index);
   record("categories",item.category??"Unclassified",item.category??"Unclassified",part,index);
   record("components",item.product,part.name??item.name,part,index);
   if(part.packageId){
    const pack=booking.bundle?.snapshot.packages?.find(pack=>pack.id===part.packageId);
    record("packages",part.packageId,pack?.name??booking.bundle?.snapshot.name??"Historical package",part,index,pack?.quantity??1);
   }
   const resources=item.resources.length?item.resources:[{id:item.product,name:item.name,units:item.units,weight:1}];
   const attributed=split(collected[index],resources.map(resource=>resource.weight));
   const attributedBooked=split(part.booked,resources.map(resource=>resource.weight));
   resources.forEach((resource,resourceIndex)=>{
    const row=recovery.get(resource.id)??{kind:"product",item_id:resource.id,bookings:0,units:0,booked_cents:0,direct_cents:0,package_cents:0};
    const usage=`${item.id}:${resource.id}`;
    if(booking.completed&&!physicalSeen.has(usage)){
     if(!physicalSeen.has(resource.id)){row.bookings=Number(row.bookings)+1;physicalSeen.add(resource.id);}
     physicalSeen.add(usage);row.units=Number(row.units)+resource.units;
    }
    row.booked_cents=Number(row.booked_cents)+attributedBooked[resourceIndex];
    if(part.packageId)row.package_cents=Number(row.package_cents)+attributed[resourceIndex];
    else row.direct_cents=Number(row.direct_cents)+attributed[resourceIndex];
    recovery.set(resource.id,row);
   });
  });
 }
 setup.average=portion(setup.revenue,1,setup.purchased);
 const known=setup.knownPurchased+setup.declined;
 setup.conversion=known?setup.knownPurchased/known:null;
 return {products:[...rows.products.values()],categories:[...rows.categories.values()],packages:[...rows.packages.values()],
  components:[...rows.components.values()], recovery:[...recovery.values()], setup, totals, attachment,
  categoryOptions:[...categoryOptions].sort(), productOptions:[...productOptions], incomplete,inferredCategories};
}

export type RecordedUpsell = { offer: string; booking: string; viewed: boolean; selected: boolean; completed: boolean; revenue: number };
export function aggregateRecordedUpsells(events: RecordedUpsell[]) {
 const offers=new Map<string,RecordedUpsell>();
 for(const event of events){
  const previous=offers.get(event.offer);
  offers.set(event.offer, previous?{...previous,viewed:previous.viewed||event.viewed,selected:previous.selected||event.selected,
   completed:previous.completed||event.completed,revenue:Math.max(previous.revenue,event.revenue)}:event);
 }
 const unique=[...offers.values()];
 return {views:unique.filter(event=>event.viewed).length,selections:unique.filter(event=>event.selected).length,
  completedBookings:new Set(unique.filter(event=>event.completed).map(event=>event.booking)).size,
  revenue:unique.reduce((sum,event)=>sum+event.revenue,0),removals:null,packageRecommendations:null};
}
