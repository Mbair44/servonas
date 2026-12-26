import {notFound} from "next/navigation";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {hashSmartUpsellToken} from "@/lib/smartUpsells";

export const dynamic="force-dynamic";
export default async function OfferCheckoutStatus({params,searchParams}:{
 params:Promise<{token:string}>;searchParams:Promise<{result?:string}>
}){
 const {token}=await params,{result}=await searchParams,db=getSupabaseAdmin();
 if(!db||token.length<32)notFound();
 let hash:string;
 try{hash=hashSmartUpsellToken(token);}catch{notFound();}
 const {data:offer,error}=await db.from("smart_upsell_offers").select("status,expires_at").eq("token_hash",hash).maybeSingle();
 if(error||!offer)notFound();
 const accepted=offer.status==="accepted";
 const available=["pending","sent","viewed","checkout_pending"].includes(offer.status)&&new Date(offer.expires_at)>new Date();
 return <main style={{maxWidth:560,margin:"4rem auto",padding:"1.5rem"}}>
  <h1>{accepted?"Rental added":result==="cancelled"?"Checkout not completed":"Checking your booking update"}</h1>
  <p>{accepted?"Your booking update has been confirmed.":result==="cancelled"
   ?"Your booking update has not been confirmed. You can return to the offer while it is available."
   :"Your update will appear after payment and booking reconciliation are confirmed. Refresh this page to check."}</p>
  {!accepted&&available&&<p><a href={`/offer/${encodeURIComponent(token)}`}>Return to offer</a></p>}
 </main>;
}
