import {NextResponse} from "next/server";
import {resolveBookingManageToken} from "@/lib/bookingManage/tokens";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {confirmCustomerDeliveryAmendment} from "@/lib/bookingManage/customerDeliveryAmendment";

export async function POST(request:Request,{params}:{params:Promise<{token:string}>}) {
 const {token}=await params,access=await resolveBookingManageToken(token),db=getSupabaseAdmin();
 if(!access||!db)return NextResponse.json({error:"Link unavailable"},{status:404});
 try {
  const {address,reviewHash,accepted}=await request.json();
  if(typeof reviewHash!=="string"||!/^[a-f0-9]{64}$/.test(reviewHash))throw Error("Review the address first.");
  return NextResponse.json(await confirmCustomerDeliveryAmendment(db,access.business_id,access.booking_id,token,address,reviewHash,accepted===true));
 } catch(error) {
  return NextResponse.json({error:error instanceof Error?error.message:"Address could not be saved."},{status:409});
 }
}
