import {findActiveManageToken} from "./staffLink.ts";
import crypto from "node:crypto";import {getSupabaseAdmin} from "@/lib/supabaseAdmin";import {bookingManageTokenHash} from "./tokenHash.ts";
export {bookingManageTokenHash} from "./tokenHash.ts";
export async function createBookingManageToken(bookingId:string,businessId:string){const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable");const token=crypto.randomBytes(32).toString("base64url");await db.from("booking_manage_tokens").update({revoked_at:new Date().toISOString()}).eq("booking_id",bookingId).is("revoked_at",null);const {error}=await db.from("booking_manage_tokens").insert({booking_id:bookingId,business_id:businessId,token_hash:bookingManageTokenHash(token)});if(error)throw new Error("Unable to create link");return token;}
export async function createBookingPaymentRequestToken(bookingId:string,businessId:string,expiresAt:Date|null){const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable");const {error:revokeError}=await db.from("booking_manage_tokens").update({revoked_at:new Date().toISOString()}).eq("booking_id",bookingId).eq("business_id",businessId).is("revoked_at",null);if(revokeError)throw new Error("Unable to rotate payment link");const token=crypto.randomBytes(32).toString("base64url");const {error}=await db.from("booking_manage_tokens").insert({booking_id:bookingId,business_id:businessId,token_hash:bookingManageTokenHash(token),expires_at:expiresAt?.toISOString()??null});if(error)throw new Error("Unable to create payment link");return token;}
export async function resolveBookingManageToken(token:string){
 const db=getSupabaseAdmin();if(!db)return null;
 const data=await findActiveManageToken(db,token);
 if(data)await db.from("booking_manage_tokens").update({last_used_at:new Date().toISOString()}).eq("token_hash",bookingManageTokenHash(token));
 return data;
}
export async function revokeBookingManageToken(bookingId:string,businessId:string){const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable");const {error}=await db.from("booking_manage_tokens").update({revoked_at:new Date().toISOString()}).eq("booking_id",bookingId).eq("business_id",businessId).is("revoked_at",null);if(error)throw new Error("Unable to revoke link");}

// Resends keep existing links valid, including when two staff requests overlap.
export async function createAdditionalBookingPaymentRequestToken(bookingId:string,businessId:string,expiresAt:Date|null){
 const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable");
 const token=crypto.randomBytes(32).toString("base64url");
 const {error}=await db.from("booking_manage_tokens").insert({booking_id:bookingId,business_id:businessId,token_hash:bookingManageTokenHash(token),source:"payment_request",expires_at:expiresAt?.toISOString()??null});
 if(error)throw new Error("Unable to create payment link. Retry the request.");
 return token;
}
