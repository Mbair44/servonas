import {NextResponse} from "next/server";
import {resolveBookingManageToken} from "@/lib/bookingManage/tokens";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {previewCustomerDeliveryAmendment} from "@/lib/bookingManage/customerDeliveryAmendment";

export async function POST(request:Request,{params}:{params:Promise<{token:string}>}) {
 const {token}=await params,access=await resolveBookingManageToken(token),db=getSupabaseAdmin();
 if(!access||!db)return NextResponse.json({error:"Link unavailable"},{status:404});
 try {
  const input=await request.json();
  return NextResponse.json(await previewCustomerDeliveryAmendment(db,access.business_id,access.booking_id,input));
 } catch(error) {
  return NextResponse.json({error:error instanceof Error?error.message:"Delivery review unavailable."},{status:409});
 }
}
