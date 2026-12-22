import "server-only";
import {getSupabaseAdmin} from "../supabaseAdmin";
import {verifyWebsiteBookingProof} from "./booking-proof";
import {publicBookingIdentity} from "./public-contract";
export async function verifyLiveWebsiteBooking(proof:unknown,slug:string,expectedBusiness?:string){
 if(typeof proof!=="string"||process.env.WEBSITE_VISUAL_PUBLIC_ENABLED!=="true"||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return false;
 const db=getSupabaseAdmin();if(!db)return false;
 const [booking,rollout]=await Promise.all([
  db.from("booking_settings").select("business_id,public_slug,enabled").eq("public_slug",slug).eq("enabled",true).maybeSingle(),
  db.from("website_visual_rollout").select("enabled").eq("singleton",true).maybeSingle(),
 ]);
 const b=booking.data?.business_id;
 if(booking.error||rollout.error||!rollout.data?.enabled||!b||expectedBusiness&&b!==expectedBusiness||
  publicBookingIdentity(b,booking.data)!==slug||!verifyWebsiteBookingProof(proof,b,slug,process.env.WEBSITE_BOOKING_SIGNING_SECRET))return false;
 const {data:access,error:accessError}=await db.rpc("platform_access_snapshot",{p_business_id:b});
 if(accessError||!access||access.suspended)return false;
 const {data:website,error:websiteError}=await db.from("business_website_settings").select("business_id").eq("business_id",b).eq("status","published").maybeSingle();
 if(websiteError||!website)return false;
 const {data,error}=await db.from("website_visual_sites").select("renderer,published_revision_id").eq("business_id",b).maybeSingle();
 return !error&&data?.renderer==="builder"&&!!data.published_revision_id;
}
