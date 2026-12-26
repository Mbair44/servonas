import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {verifyCheckoutPlace} from "@/lib/checkoutGooglePlace";
import {CheckoutTiming} from "@/lib/checkoutTiming";
import {deliveryQuoteMessage,quoteBusinessDeliveryReadOnly} from "@/lib/deliveryQuote";

export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;
 const timing=new CheckoutTiming("delivery_quote");
 try{
  const body=await request.json() as {googlePlaceId?:string};
  if(!body.googlePlaceId)return NextResponse.json({error:"Choose a complete delivery address from the suggestions."},{status:400});
  const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Delivery calculation is temporarily unavailable."},{status:503});
  const [{data:booking},destination]=await Promise.all([
   timing.measure("tenant",()=>db.from("booking_settings").select("business_id").ilike("public_slug",businessSlug).eq("enabled",true).maybeSingle()),
   timing.measure("address",()=>verifyCheckoutPlace(businessSlug,body.googlePlaceId!))
  ]);
  if(!booking)return NextResponse.json({error:"This booking page is unavailable."},{status:404});
  if(!destination)return NextResponse.json({error:"We couldn't verify that delivery address. Choose an address suggestion and try again."},{status:400});
  const [quote,rule,settings]=await Promise.all([
   timing.measure("delivery",()=>quoteBusinessDeliveryReadOnly(db,booking.business_id,destination,{timing})),
   timing.measure("delivery_rules",()=>db.from("rental_delivery_rules").select("id").eq("business_id",booking.business_id).eq("active",true).limit(1).maybeSingle()),
   timing.measure("delivery_settings",()=>db.from("delivery_fee_settings").select("enabled").eq("business_id",booking.business_id).maybeSingle())
  ]);
  if(rule.error||settings.error||(!quote&&settings.data?.enabled!==false))throw Error("delivery_settings_unavailable");
  return NextResponse.json({...quote??{enabled:false,eligible:true,requiresQuote:false,feeCents:0,taxCents:0},
   requiresCartValidation:Boolean(rule.data)},{headers:{"Cache-Control":"no-store",...timing.headers()}});
 }catch(error){
  console.error("Delivery quote failed",{businessSlug,operation:"delivery_quote",errorCode:error instanceof Error?error.message:"unknown"});
  return NextResponse.json({error:deliveryQuoteMessage(error),code:"delivery_quote_unavailable"},{status:503});
 }
}
