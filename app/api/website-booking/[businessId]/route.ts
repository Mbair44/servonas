import {loadPublicVisual,liveBookingSlug,platformOrigin} from "@/lib/website-builder/public-server";
import {issueWebsiteBookingProof} from "@/lib/website-builder/booking-proof";
export const dynamic="force-dynamic";
export async function GET(_request:Request,{params}:{params:Promise<{businessId:string}>}){
 const {businessId}=await params;
 const visual=await loadPublicVisual(businessId);
 const slug=visual?await liveBookingSlug(businessId):null;
 const proof=slug?issueWebsiteBookingProof(businessId,slug,process.env.WEBSITE_BOOKING_SIGNING_SECRET):null;
 if(!slug||!proof)return new Response("Booking is unavailable.",{status:404,headers:{"Cache-Control":"no-store"}});
 const url=new URL("/book/"+encodeURIComponent(slug),platformOrigin());url.searchParams.set("wb",proof);
 return new Response(null,{status:303,headers:{Location:url.toString(),"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
}
