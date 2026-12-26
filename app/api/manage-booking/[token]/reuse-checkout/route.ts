import {NextResponse} from "next/server";
import {resolveBookingManageToken} from "@/lib/bookingManage/tokens";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {readCheckoutSnapshot,checkoutReviewMessage} from "@/lib/bookingManage/existingCheckout";
import {recoverExistingCheckout} from "@/lib/bookingManage/recoverExistingCheckout";

export const runtime="nodejs";
export const dynamic="force-dynamic";
function reply(body:unknown,status=200){
 return NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache"}});
}

export async function POST(_request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params,db=getSupabaseAdmin();
 if(!db)return reply({error:"This booking link is unavailable."},503);
 try{
  const result=await recoverExistingCheckout({
   resolve:()=>resolveBookingManageToken(token),
   read:access=>readCheckoutSnapshot(db,access.business_id,access.booking_id),
   retrieve:snapshot=>stripeClient().checkout.sessions.retrieve(snapshot.claim.session_id!,{expand:["payment_intent"]},{stripeAccount:snapshot.account})
  });
  if("checkoutUrl" in result)return reply({checkoutUrl:result.checkoutUrl});
  // Only fixed reason codes are logged. Never log tokens, IDs, URLs or provider data.
  console.warn("manage_checkout_reuse_rejected",{reason:result.reason});
  return reply({error:result.error},result.status);
 }catch{
  console.warn("manage_checkout_reuse_rejected",{reason:"lookup_unavailable"});
  return reply({error:checkoutReviewMessage},503);
 }
}
