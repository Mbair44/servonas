import {resolveMixedBookingPresentation,rentalLineDescription} from "@/lib/rentalBookingPresentation";
import type {SupabaseClient} from "@supabase/supabase-js";
import {dateInTimeZone,zonedDateTimeToUtc} from "@/lib/bookingTime";
import {GoogleGeocodingProvider} from "@/lib/geocoding/googleProvider";
import {resolveServiceLocationAddress} from "@/lib/geocoding/service";

type RentalJobDatabaseError={code?:string;message?:string;details?:string;hint?:string};

export class RentalBookingJobPersistenceError extends Error{
 constructor(readonly operation:string,readonly resource:string,readonly databaseError:RentalJobDatabaseError|null|undefined){
  super(`${operation} failed (${databaseError?.code??"unknown"}).`);
  this.name="RentalBookingJobPersistenceError";
 }
}

export async function ensureRentalBookingJob(db:SupabaseClient,bookingId:string){
 const {data:booking,error}=await db.from("bookings").select("id,business_id,customer_id,job_id,rental_ends_at,event_start_time,event_end_time,delivery_address,delivery_city,delivery_state,delivery_zip,notes,discount_snapshot,tax_snapshot,subtotal_cents,tax_cents,delivery_fee_cents,discount_cents,total_cents,balance_due_cents,amount_paid_cents,booking_bundle_selections(rental_subtotal_cents,bundle_snapshot,selection_snapshot),bookings_items:booking_items(rental_date,quantity,item_name_snapshot,operator_selected,operator_billable_hours,operator_hourly_rate_cents,operator_charge_cents,option_selections,inventory_items(name))").eq("id",bookingId).maybeSingle();
 if(error)throw new RentalBookingJobPersistenceError("load_rental_booking","bookings",error);
 if(!booking)throw new Error("Rental booking could not be loaded (not_found).");
 // Repair/link booking-originated add-ons even when a prior webhook already
 // created the job. The update is idempotent and does not change totals.
 if(booking.job_id){
  const linkedAddons=await db.from("job_addons").update({job_id:booking.job_id}).eq("business_id",booking.business_id).eq("booking_id",booking.id).is("job_id",null);
  if(linkedAddons.error)throw new RentalBookingJobPersistenceError("link_booking_addons_to_existing_job","job_addons",linkedAddons.error);
  return booking.job_id;
 }
 if(!booking.business_id||!booking.customer_id)throw new Error("Rental booking is missing its business or customer.");
 const {data:business}=await db.from("businesses").select("timezone").eq("id",booking.business_id).maybeSingle();
 const items=(booking.bookings_items??[]) as any[];
 const rentalDate=items[0]?.rental_date as string|undefined;
 if(!rentalDate||!booking.event_start_time||!booking.event_end_time)throw new Error("Rental booking is missing its event schedule.");
 const address=[booking.delivery_address,booking.delivery_city,booking.delivery_state,booking.delivery_zip].filter(Boolean).join(", ");
 let {data:location}=await db.from("service_locations").select("id").eq("business_id",booking.business_id).eq("customer_id",booking.customer_id).eq("street_address",booking.delivery_address).eq("is_deleted",false).limit(1).maybeSingle();
 if(!location){const {count}=await db.from("service_locations").select("id",{count:"exact",head:true}).eq("business_id",booking.business_id).eq("customer_id",booking.customer_id).eq("is_deleted",false);const created=await db.from("service_locations").insert({business_id:booking.business_id,customer_id:booking.customer_id,location_name:(count??0)===0?"Primary location":"Event location",street_address:booking.delivery_address,city:booking.delivery_city,state:booking.delivery_state||"N/A",postal_code:booking.delivery_zip,country:"US",is_primary:(count??0)===0,is_active:true}).select("id").single();if(created.error)throw new RentalBookingJobPersistenceError("create_rental_service_location","service_locations",created.error);location=created.data;}
 if(process.env.GOOGLE_MAPS_API_KEY){
  const result=await resolveServiceLocationAddress({supabase:db,businessId:booking.business_id,serviceLocationId:location.id,provider:new GoogleGeocodingProvider()});
  if(!result.ok)console.warn("Rental delivery address needs staff verification",{bookingId,businessId:booking.business_id,serviceLocationId:location.id,status:result.status});
 }
 const mixed=resolveMixedBookingPresentation(booking.booking_bundle_selections);
 const timeZone=business?.timezone||"America/Phoenix";
 const pickupDate=mixed&&booking.rental_ends_at?dateInTimeZone(new Date(booking.rental_ends_at),timeZone):rentalDate;
 const start=zonedDateTimeToUtc(rentalDate,String(booking.event_start_time).slice(0,5),timeZone);
 const end=zonedDateTimeToUtc(pickupDate,String(booking.event_end_time).slice(0,5),timeZone);
 const itemSummary=mixed?mixed.lines.flatMap(line=>[`${line.name} × ${line.quantity}`,rentalLineDescription(line)].filter(Boolean)):items.flatMap(row=>{const item=Array.isArray(row.inventory_items)?row.inventory_items[0]:row.inventory_items,lines=[`${row.item_name_snapshot??item?.name??"Rental item"} × ${row.quantity}`];if(row.operator_selected)lines.push(`Professional Operator: ${row.operator_billable_hours} hour${row.operator_billable_hours===1?"":"s"} × $${(Number(row.operator_hourly_rate_cents??0)/100).toFixed(2)}/hour — $${(Number(row.operator_charge_cents??0)/100).toFixed(2)}`);return lines;});
 const firstItem=items[0]&&(Array.isArray(items[0].inventory_items)?items[0].inventory_items[0]:items[0].inventory_items);
 const payload={business_id:booking.business_id,customer_id:booking.customer_id,service_location_id:location.id,title:!mixed&&items.length===1&&firstItem?.name?firstItem.name:"Party rental reservation",status:"scheduled",starts_at:start.toISOString(),ends_at:end.toISOString(),service_address:address,description:["Rental items:",...itemSummary,booking.notes?`Notes: ${booking.notes}`:""].filter(Boolean).join("\n"),subtotal:(Number(booking.subtotal_cents??booking.total_cents??0)+Number(booking.delivery_fee_cents??0)-(booking.tax_snapshot?.settings?.displayMode==="inclusive"?Number(booking.tax_cents??0):0))/100,tax_amount:Number(booking.tax_cents??0)/100,discount_amount:Number(booking.discount_cents??0)/100,discount_snapshot:booking.discount_snapshot,booking_source:"website",estimated_duration_minutes:Math.max(1,Math.round((end.getTime()-start.getTime())/60000)),payment_status:Number(booking.amount_paid_cents||0)>0?(Number(booking.balance_due_cents||0)>0?"partially_paid":"paid"):"unpaid",request_key:booking.id};
 let {data:job,error:jobError}=await db.from("jobs").insert(payload).select("id").single();
 if(jobError?.code==="23505"){const existing=await db.from("jobs").select("id").eq("business_id",booking.business_id).eq("request_key",booking.id).maybeSingle();job=existing.data;jobError=existing.error;}
 if(jobError)throw new RentalBookingJobPersistenceError("create_rental_job","jobs",jobError);
 if(!job)throw new Error("Rental job could not be created (no row returned).");
 const linked=await db.from("bookings").update({job_id:job.id}).eq("id",booking.id).is("job_id",null);
 if(linked.error)throw new RentalBookingJobPersistenceError("link_rental_job","bookings",linked.error);
 const linkedAddons=await db.from("job_addons").update({job_id:job.id}).eq("business_id",booking.business_id).eq("booking_id",booking.id).is("job_id",null);
 if(linkedAddons.error)throw new RentalBookingJobPersistenceError("link_booking_addons_to_job","job_addons",linkedAddons.error);
 return job.id;
}
