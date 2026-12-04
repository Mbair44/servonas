import type {SupabaseClient} from "@supabase/supabase-js";

export const mixedBookingChangeMessage="Changes to dates, equipment, delivery, payment or cancellation require review by the rental business.";
export const bundlePresentationFields="rental_subtotal_cents,bundle_snapshot,selection_snapshot";
export const mixedBookingMoneyFields="subtotal_cents,discount_cents,delivery_fee_cents,tax_cents,total_cents,deposit_cents,amount_paid_cents,refunded_cents,balance_due_cents";

type Row=Record<string,unknown>;
const record=(value:unknown):Row=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:{};
const rows=(value:unknown)=>Array.isArray(value)?value.map(record):[];
const cents=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value:null;

export type RentalDocumentLine={id:string;name:string;quantity:number;unitPriceCents:number;totalCents:number;components:{name:string;quantity:number}[]};
export function isMixedBookingSnapshot(value:unknown){
 const bundle=record(Array.isArray(value)?value[0]:value);
 return record(bundle.bundle_snapshot).version===2;
}

export function resolveMixedBookingPresentation(value:unknown){
 const bundle=record(Array.isArray(value)?value[0]:value);
 if(!isMixedBookingSnapshot(bundle))return null;
 function line(raw:Row,key:"id"|"inventoryItemId",included:boolean):RentalDocumentLine{
  const quantity=cents(raw.quantity),unitPriceCents=cents(raw.unitPriceCents);
  const components=rows(raw.components).map(component=>{
   const count=cents(component.quantity);
   if(typeof component.name!=="string"||!component.name||!count)throw Error("Rental component snapshot is incomplete.");
   return {name:component.name,quantity:count};
  });
  if(typeof raw[key]!=="string"||typeof raw.name!=="string"||!raw.name||!quantity||unitPriceCents===null||
    !Number.isSafeInteger(quantity*unitPriceCents)||(included&&!components.length))throw Error("Rental line snapshot is incomplete.");
  return {id:String(raw[key]),name:raw.name,quantity,unitPriceCents,totalCents:quantity*unitPriceCents,components};
 }
 const packages=rows(record(bundle.bundle_snapshot).packages).map(row=>line(row,"id",true));
 const direct=rows(record(bundle.selection_snapshot).direct).map(row=>line(row,"inventoryItemId",false));
 const lines=[...direct,...packages];
 if(!packages.length||lines.reduce((sum,item)=>sum+item.totalCents,0)!==cents(bundle.rental_subtotal_cents))throw Error("Rental snapshot does not reconcile.");
 return {lines,subtotalCents:Number(bundle.rental_subtotal_cents)};
}

export function rentalLineDescription(line:RentalDocumentLine){
 return line.components.length?`Includes ${line.components.map(item=>`${item.quantity} × ${item.name}`).join(", ")} per package`:"";
}

export function mixedBookingStatus(bookingStatus:string,attemptStatus?:string|null){
 if(attemptStatus==="refund_required")return "Payment requires review";
 if(attemptStatus==="paid_review"&&["pending_payment","paid","confirmed"].includes(bookingStatus))return "Payment under review";
 return bookingStatus.replaceAll("_"," ");
}

export function mixedBookingBalance(booking:{status:string;total_cents:number;amount_paid_cents?:number|null;refunded_cents?:number|null;balance_due_cents:number}){
 const received=Math.max(0,Number(booking.amount_paid_cents??0)-Number(booking.refunded_cents??0));
 // An unconfirmed reservation initially stores the balance after the proposed
 // deposit. The deposit is not money received until fulfillment records it.
 return {received,due:booking.status==="pending_payment"?Math.max(0,booking.total_cents-received):booking.balance_due_cents};
}

export async function loadRentalBundlePresentation(db:SupabaseClient,businessId:string,bookingId:string){
 const {data,error}=await db.from("booking_bundle_selections").select(bundlePresentationFields)
  .eq("business_id",businessId).eq("booking_id",bookingId).maybeSingle();
 if(error)throw Error("Rental booking type could not be verified.");
 return data;
}

export async function assertLegacyBookingChange(db:SupabaseClient,businessId:string,bookingId:string){
 if(isMixedBookingSnapshot(await loadRentalBundlePresentation(db,businessId,bookingId)))throw Error(mixedBookingChangeMessage);
}

export async function mixedBookingMayConfirm(db:SupabaseClient,businessId:string,bookingId:string,status:string){
 if(status!=="confirmed")return false;
 const {data,error}=await db.from("mixed_checkout_payment_state").select("status,resolution_reason")
  .eq("business_id",businessId).eq("booking_id",bookingId).maybeSingle();
 return !error&&data?.status==="finalized"&&!data.resolution_reason;
}

export async function isMixedBookingJob(db:SupabaseClient,businessId:string,jobId:string){
 const {data,error}=await db.from("bookings").select("id").eq("business_id",businessId).eq("job_id",jobId).maybeSingle();
 if(error)throw Error("Rental booking type could not be verified.");
 return data?isMixedBookingSnapshot(await loadRentalBundlePresentation(db,businessId,data.id)):false;
}
