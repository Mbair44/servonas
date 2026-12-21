import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {canRecoverBookingCommunications} from "./bookingRecoveryAuthorization";

import {BookingRecoveryError} from "./bookingRecoveryError";

/** Read-only authorization. Does not repair memberships or grant platform-wide access. */
export async function authorizeBookingRecoveryWorkspace(slug:string,createSession:typeof createSupabaseServerClient=createSupabaseServerClient){
 const session=await createSession();
 const {data:{user},error:authError}=await session.auth.getUser();
 if(authError||!user)throw new BookingRecoveryError(401,"Authentication required.");
 const {data:business,error}=await session.from("businesses").select("id,slug,owner_user_id")
  .eq("slug",slug).eq("is_deleted",false).maybeSingle();
 if(error)throw new BookingRecoveryError(503,"Workspace access could not be verified.");
 if(!business)throw new BookingRecoveryError(404,"Workspace not found.");
 let role:string|null=business.owner_user_id===user.id?"owner":null;
 if(!role){
  const membership=await session.from("business_members").select("role")
   .eq("business_id",business.id).eq("user_id",user.id).maybeSingle();
  if(membership.error)throw new BookingRecoveryError(503,"Workspace access could not be verified.");
  role=membership.data?.role??null;
 }
 if(!canRecoverBookingCommunications(role))throw new BookingRecoveryError(403,"Owner or manager access required.");
 return {businessId:business.id as string,businessSlug:business.slug as string,actorId:user.id};
}
