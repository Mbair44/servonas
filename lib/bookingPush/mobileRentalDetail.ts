import type {MobileBookingNoticeDetail} from "../../packages/shared/src/bookingNotification";
type RentalBooking={booking_number:number|string;status:string;rental_starts_at:string|null;rental_ends_at:string|null;delivery_address:string|null;delivery_city:string|null;delivery_state:string|null;delivery_zip:string|null;job_id:string|null;total_cents?:number;event_start_time?:string|null;event_end_time?:string|null};
export function isAvailableBookingStatus(status:string,kind:"rental"|"service"){
 return (kind==="rental"?["confirmed","paid","completed"]:["confirmed","scheduled","dispatched","en_route","arrived","in_progress","completed"]).includes(status);
}
export function projectMobileRentalDetail(input:{id:string;businessId:string;booking:RentalBooking;financial:boolean;
 customer:{first_name?:string|null;last_name?:string|null;company_name?:string|null}|null;
 items:{quantity:number;rental_date?:string;item_name_snapshot?:string|null;inventory_items?:unknown}[];
 bundle:unknown;timezone:string|null}):Extract<MobileBookingNoticeDetail,{kind:"rental"}>{
 const {booking,customer,items,bundle,financial,businessId}=input;
 const bundleData=bundle as {bundle_snapshot?:{version?:number;name?:unknown;packages?:unknown};selection_snapshot?:{direct?:unknown}}|null;
 const snapshot=bundleData?.bundle_snapshot;
 const mixed=snapshot?.version===2;
 const namedLines=(value:unknown)=>Array.isArray(value)?value.flatMap((line:unknown)=>{
  if(!line||typeof line!=="object")return [];
  const row=line as {name?:unknown;quantity?:unknown};
  return typeof row.name==="string"&&typeof row.quantity==="number"&&Number.isSafeInteger(row.quantity)&&row.quantity>0
   ?[{name:row.name,quantity:row.quantity}]:[];
 }):[];
 const packages=mixed?namedLines(snapshot?.packages).map(l=>l.name):typeof snapshot?.name==="string"?[snapshot.name]:[];
 const dates=items.map(r=>r.rental_date).filter((v):v is string=>!!v).sort();
 const itemLines=mixed?namedLines(bundleData?.selection_snapshot?.direct):
  items.map(r=>{
   const raw=Array.isArray(r.inventory_items)?r.inventory_items[0]:r.inventory_items;
   const inventory=raw as {name?:string;business_id?:string}|null;
   return {name:r.item_name_snapshot||(inventory?.business_id===businessId?inventory.name:null)||"Rental item",quantity:Number(r.quantity)||1};
  });
 return {kind:"rental",id:input.id,reference:String(booking.booking_number),status:booking.status,
  customerName:customer?.company_name||[customer?.first_name,customer?.last_name].filter(Boolean).join(" ")||"Customer",
  eventDate:dates[0]??booking.rental_starts_at??null,timezone:input.timezone||"UTC",eventStartTime:booking.event_start_time??null,eventEndTime:booking.event_end_time??null,items:itemLines,packages,
  deliveryAddress:[booking.delivery_address,booking.delivery_city,booking.delivery_state,booking.delivery_zip].filter(Boolean).join(", ")||null,
  pickupDate:booking.rental_ends_at??null,jobId:booking.job_id??null,
  totalCents:financial&&typeof booking.total_cents==="number"?booking.total_cents:null,currency:"USD"};
}
