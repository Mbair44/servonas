import test, {mock} from "node:test";
import assert from "node:assert/strict";

// Exercise the real shared application entry points with a disposable RPC
// boundary and a mocked post-commit scheduler. Native SQL is tested separately.
test("confirmed service creation and transition schedule only after successful persistence", async () => {
  const calls:string[]=[];
  let fail=false,existing=false;
  const moduleMock=(path:string,namedExports:Record<string,unknown>)=>
    mock.module(new URL("../"+path,import.meta.url),{namedExports:namedExports});
  moduleMock("lib/bookingPush/schedule.ts",{scheduleBookingPush:()=>calls.push("schedule")});
  moduleMock("lib/supabaseAdmin.ts",{getSupabaseAdmin:()=>({rpc:async(name:string)=>{
    calls.push(name);
    if(fail)return {data:null,error:{message:"failed"}};
    return name==="create_service_job_with_confirmation_origin"
      ? {data:[{job_id:"job",duplicate:existing}],error:null}
      : {data:true,error:null};
  }})});
  moduleMock("lib/communications/jobNotificationService.ts",{JobNotificationService:{
    jobBooked:async()=>{},jobConfirmed:async()=>{},technicianAssigned:async()=>{},
  }});
  moduleMock("lib/communications/rentalLifecycleSms.ts",{sendRentalLifecycleSms:async()=>{}});
  moduleMock("lib/financial/recurringBilling.ts",{processCompletedJobBilling:async()=>({ok:true})});
  const {createServiceJob}=await import("../lib/jobs/createServiceJob");
  const supabase={from:()=>({select:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null})})})})}),
    rpc:async()=>({error:null})};
  const input={supabase:supabase as never,businessId:"business",actorUserId:"actor",requestKey:"request",
    payload:{status:"confirmed"},technicianIds:[],primaryTechnicianId:null};
  await createServiceJob(input);
  assert.deepEqual(calls,["create_service_job_with_confirmation_origin","schedule"]);
  calls.length=0;
  await createServiceJob({...input,payload:{status:"pending"}});
  assert.deepEqual(calls,["create_service_job_with_confirmation_origin"]);
  calls.length=0;existing=true;
  await createServiceJob(input);
  assert.deepEqual(calls,["create_service_job_with_confirmation_origin"]);
  calls.length=0;existing=false;fail=true;
  await assert.rejects(()=>createServiceJob(input));
  assert.deepEqual(calls,["create_service_job_with_confirmation_origin"]);
  calls.length=0;fail=false;
  const {changeJobStatusWorkflow}=await import("../lib/jobs/changeJobStatus");
  const jobDb={rpc:async(name:string)=>{assert.equal(name,"job_workflow_enforced");return {data:false,error:null};},from:()=>({select:()=>({eq:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:{status:"pending"},error:null})})})})})})};
  const transition={supabase:jobDb as never,businessId:"business",actorUserId:"actor",jobId:"job",status:"confirmed"};
  await changeJobStatusWorkflow(transition);
  assert.deepEqual(calls,["confirm_registered_service_job","schedule"]);
  calls.length=0;fail=true;
  await assert.rejects(()=>changeJobStatusWorkflow(transition));
  assert.deepEqual(calls,["confirm_registered_service_job"]);
  calls.length=0;
  const {finalizeMixedInvoiceLater}=await import("../lib/mixedCheckoutFinalization");
  const mixedDb={rpc:async(name:string)=>{calls.push(name);return {data:fail?null:"finalized",error:fail?{}:null};}};
  fail=false;
  await finalizeMixedInvoiceLater(mixedDb as never,{businessId:"business",bookingId:"booking"},"fingerprint");
  assert.deepEqual(calls,["finalize_mixed_checkout_with_confirmation_event","schedule"]);
  calls.length=0;fail=true;
  await assert.rejects(()=>finalizeMixedInvoiceLater(mixedDb as never,{businessId:"business",bookingId:"booking"},"fingerprint"));
  assert.deepEqual(calls,["finalize_mixed_checkout_with_confirmation_event"]);
});
