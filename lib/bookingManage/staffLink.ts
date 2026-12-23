import type {SupabaseClient} from "@supabase/supabase-js";
import {randomBytes} from "node:crypto";
import {bookingManageTokenHash} from "./tokenHash.ts";
import {canManageCustomers} from "../access.ts";

export async function authorizedManageBooking(db:SupabaseClient, businessId:string, jobId:string, role:string){
 if(!canManageCustomers(role))throw new Error("Not authorized");
 const {data,error}=await db.from("bookings").select("id,status").eq("business_id",businessId).eq("job_id",jobId).maybeSingle();
 if(error||!data)throw new Error("Booking not found");
 if(!["pending_payment","confirmed","paid","completed"].includes(data.status))throw new Error("This booking cannot use a manage link.");
 return data as {id:string;status:string};
}

// Payment request tokens already support multiple active links. The portal
// accepts the same hashed bearer token without requiring a new schema.
export async function issueStaffManageLink(db:SupabaseClient, bookingId:string, businessId:string, rotate=false){
 const token=randomBytes(32).toString("base64url");
 const hash=bookingManageTokenHash(token);
 const {error}=await db.from("booking_manage_tokens").insert({booking_id:bookingId,business_id:businessId,token_hash:hash,source:"payment_request"});
 if(error)throw new Error("Unable to create link.");
 if(rotate){
  const {error:revokeError}=await db.from("booking_manage_tokens").update({revoked_at:new Date().toISOString()})
   .eq("booking_id",bookingId).eq("business_id",businessId).is("revoked_at",null).neq("token_hash",hash);
  if(revokeError)throw new Error("Unable to disable previous links.");
 }
 return token;
}

export async function findActiveManageToken(db:SupabaseClient,token:string,now=new Date()){
 if(!/^[A-Za-z0-9_-]{32,128}$/.test(token))return null;
 const {data,error}=await db.from("booking_manage_tokens").select("booking_id,business_id")
  .eq("token_hash",bookingManageTokenHash(token)).is("revoked_at",null)
  .or(`expires_at.is.null,expires_at.gt.${now.toISOString()}`).maybeSingle();
 return error?null:data??null;
}
