import {NextResponse} from "next/server";
import {prepareRevisionSmartUpsellCheckout} from "@/lib/bookingManage/smartUpsellRevisionCheckout";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeConnectBaseUrl} from "@/lib/stripeConnect";

/** The revision-bound checkout validates the offer before creating a hold or payment. */
export async function POST(request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params,db=getSupabaseAdmin();
 if(!db)return NextResponse.json({error:"Checkout is temporarily unavailable."},{status:503});
 try{
  // Never put the bearer token in a redirect derived from an untrusted Host header.
  const origin=stripeConnectBaseUrl(),form=await request.formData();
  const inventoryItemId=typeof form.get("inventoryItemId")==="string"?String(form.get("inventoryItemId")):null;
  const quoteFingerprint=typeof form.get("quoteFingerprint")==="string"?String(form.get("quoteFingerprint")):null;
  const staged=await prepareRevisionSmartUpsellCheckout(db,{token,origin,inventoryItemId,quoteFingerprint});
  if(!staged.checkoutUrl)return NextResponse.redirect(new URL(`/offer/${encodeURIComponent(token)}/checkout?result=processing`,origin),303);
  return NextResponse.redirect(staged.checkoutUrl,303);
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Checkout could not be started."},{status:409});}
}
