// Optional application integration. Requires the separately reviewed drain
// contract to be installed before this code is deployed.
import {randomUUID} from "node:crypto";
import {NextResponse} from "next/server";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

export async function withReleaseDrain(
 request:Request, worker:string, run:()=>Promise<Response>
):Promise<Response>{
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();
 if(!db)return NextResponse.json({error:"Worker control unavailable"},{status:503});
 const claim=randomUUID();
 const {data:accepted,error}=await db.rpc("release_drain_claim",{p_worker:worker,p_claim:claim});
 if(error||accepted!==true)return NextResponse.json({error:"Worker temporarily paused"},{status:503});
 try{
  const response=await run();
  // A settled worker means the handler returned successfully. Provider and
  // financial operation states still require independent reconciliation.
  const {data:finished,error:finishError}=await db.rpc("release_drain_finish",{
   p_claim:claim,p_state:response.ok?"settled":"unknown"
  });
  if(finishError||finished!==true)return NextResponse.json({error:"Worker outcome requires review"},{status:503});
  return response;
 }catch{
  try{await db.rpc("release_drain_finish",{p_claim:claim,p_state:"unknown"})}catch{}
  return NextResponse.json({error:"Worker outcome requires review"},{status:503});
 }
}
