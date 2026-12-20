/** Close only the checkout claim belonging to a verified, fulfilled Stripe session. */
export async function closeVerifiedCheckoutClaim(db:any,businessId:string,bookingId:string,sessionId:string){
  if(!businessId||!bookingId||!sessionId)throw new Error("Verified checkout identity is required.");
  return await db.from("p0_booking_checkout_claims")
    .update({status:"paid",updated_at:new Date().toISOString()})
    .eq("business_id",businessId).eq("booking_id",bookingId)
    .eq("session_id",sessionId).eq("status","active");
}
