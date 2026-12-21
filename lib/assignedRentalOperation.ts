import type {SupabaseClient} from "@supabase/supabase-js";
import {processCompletedJobBilling} from "./financial/recurringBilling";
import {sendRentalLifecycleSms} from "./communications/rentalLifecycleSms";

/** Shared orchestration for the existing assigned-operation RPC. */
export async function transitionAssignedRentalOperation(supabase:SupabaseClient,operation:{id:string;booking_id:string;job_id:string|null;operation_type:string},status:string,requestId:string){
  const {data,error}=await supabase.rpc("transition_assigned_rental_operation_v1",{p_operation_id:operation.id,p_status:status,p_request_id:requestId});
  if(error)return {error,attention:false};
  if(!data?.replayed&&status==="en_route")await sendRentalLifecycleSms({bookingId:operation.booking_id,type:operation.operation_type==="pickup"?"pickup_en_route":"technician_en_route"}).catch(()=>undefined);
  let attention=false;
  if(!data?.replayed&&status==="completed"&&operation.operation_type==="delivery"&&operation.job_id){
    const billing=await processCompletedJobBilling(operation.job_id);
    attention=!billing.ok||billing.action==="payment_failed";
  }
  return {error:null,attention};
}
