"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canManageBusiness } from "@/lib/access";
import { requireWorkspace,requireWorkspaceCapability,requireFinancialWorkspace,requireFinancialWorkspaceCapability } from "@/lib/workspace";
import { stripeClient,stripeProviderError } from "@/lib/stripeConnect";
import { stripeAutomaticTaxReadiness } from "@/lib/financial/stripeTax";
import {StripeTaxSettingsSyncError,syncConnectedStripeTaxSettings,type StripeTaxSettingsDiagnostic} from "@/lib/stripeTaxSettings";
import {validStripeTaxCode} from "@/lib/stripeTaxCodes";
import {validateEmployeeNumbering} from "@/lib/employeeNumbering";
import {hasIndustryCapability} from "@/lib/industryCapabilities";
import {poolChemistryFields} from "@/lib/poolService";
import {isServonasPlatformAdmin} from "@/lib/platformAccess";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {PaymentSetupError,prepareStripeAccount,refreshMappedStripeAccount,stripeAccountDestination} from "@/lib/turnkeyStripeConnect";
const text=(f:FormData,k:string)=>String(f.get(k)??"").trim();
export async function updateBusinessSettings(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"business_onboarding"); if(!canManageBusiness(role)) redirect(`/app/${slug}/settings?error=Only+owners+and+admins+can+change+settings`);
 const payload={name:text(formData,"name"),email:text(formData,"email")||null,phone:text(formData,"phone")||null,timezone:text(formData,"timezone")||"America/Phoenix",primary_color:text(formData,"primaryColor")||"#2563eb",website_url:text(formData,"websiteUrl")||null,address_line1:text(formData,"addressLine1")||null,address_line2:text(formData,"addressLine2")||null,city:text(formData,"city")||null,state:text(formData,"state")||null,postal_code:text(formData,"postalCode")||null,updated_by:user.id,updated_at:new Date().toISOString()};
 if(!payload.name) redirect(`/app/${slug}/settings?error=Business+name+is+required`);
 const {error}=await supabase.from("businesses").update(payload).eq("id",business.id); if(error) redirect(`/app/${slug}/settings?error=${encodeURIComponent(error.message)}`);
 let syncMessage="Settings saved";
 const {data:paymentAccount}=await supabase.from("business_payment_accounts").select("provider_account_id,country").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 if(paymentAccount?.provider_account_id)try{await syncConnectedStripeTaxSettings({businessId:business.id,accountId:paymentAccount.provider_account_id,business:{...payload,country:paymentAccount.country}});syncMessage="Settings saved and Stripe Tax settings synchronized";}catch(syncError){const message=syncError instanceof StripeTaxSettingsSyncError?syncError.message:"Stripe Tax settings could not be synchronized.";console.warn("Business address saved but Stripe Tax synchronization needs attention",{businessId:business.id,accountId:paymentAccount.provider_account_id,reason:syncError instanceof StripeTaxSettingsSyncError?syncError.code:"unknown"});syncMessage=`Settings saved. ${message}`;}
 revalidatePath(`/app/${slug}`); revalidatePath(`/app/${slug}/settings`); redirect(`/app/${slug}/settings?success=${encodeURIComponent(syncMessage)}`);
}

export async function syncStripeTaxSettings(slug:string){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"business_onboarding");
 if(!canManageBusiness(role))redirect(`/app/${slug}/settings?error=${encodeURIComponent("Only owners and admins can sync Stripe Tax settings.")}#payments`);
 const {data:paymentAccount}=await supabase.from("business_payment_accounts").select("provider_account_id,country").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 let result:StripeTaxSettingsDiagnostic;
 try{result=await syncConnectedStripeTaxSettings({businessId:business.id,accountId:paymentAccount?.provider_account_id,business:{...business,country:paymentAccount?.country}});}catch(error){
  const message=error instanceof StripeTaxSettingsSyncError?error.message:"Stripe Tax settings could not be synchronized.";
  redirect(`/app/${slug}/settings?error=${encodeURIComponent(message)}#payments`);
 }
 revalidatePath(`/app/${slug}/settings`);
 redirect(`/app/${slug}/settings?success=${encodeURIComponent(`Stripe Tax settings synchronized (${result.status??"unknown status"}).`)}#payments`);
}

export async function deleteWorkspace(slug:string,formData:FormData){
 const {supabase,user,business}=await requireWorkspace(slug);
 const target=`/app/${slug}/settings`;
 if(!await isServonasPlatformAdmin(user))redirect(`${target}?error=${encodeURIComponent("Only a confirmed Servonas administrator can delete a workspace.")}#delete-workspace`);
 const confirmation=text(formData,"confirmation");
 if(confirmation!==business.name||formData.get("acknowledge")!=="on")redirect(`${target}?error=${encodeURIComponent("Type the exact workspace name and confirm that you understand the deletion.")}#delete-workspace`);

 const [{data:subscription},{data:paymentAccount}]=await Promise.all([
  supabase.from("business_platform_subscriptions").select("stripe_subscription_id,status").eq("business_id",business.id).maybeSingle(),
  supabase.from("business_payment_accounts").select("provider_account_id").eq("business_id",business.id).eq("provider","stripe").maybeSingle(),
 ]);
 try{
  const stripeNeeded=Boolean(subscription?.stripe_subscription_id||paymentAccount?.provider_account_id);
  const stripe=stripeNeeded?stripeClient():null;
  if(subscription?.stripe_subscription_id&&!['canceled','incomplete_expired'].includes(subscription.status))await stripe!.subscriptions.cancel(subscription.stripe_subscription_id);
  if(paymentAccount?.provider_account_id)await stripe!.accounts.del(paymentAccount.provider_account_id);
 }catch(error){
  const detail=stripeProviderError(error);
  console.error("Workspace external billing cleanup failed",{businessId:business.id,userId:user.id,...detail});
  redirect(`${target}?error=${encodeURIComponent(`The workspace was not deleted because Stripe cleanup failed: ${detail.message}`)}#delete-workspace`);
 }
 // Use the authenticated session for the database's independent @servonas.com
 // authorization check. The workspace context uses the admin client here.
 const sessionSupabase=await createSupabaseServerClient();
 const {error}=await sessionSupabase.rpc("delete_owned_workspace",{p_business_id:business.id,p_confirmation:confirmation});
 if(error){
  console.error("Workspace deletion failed",{businessId:business.id,userId:user.id,code:error.code,message:error.message});
  redirect(`${target}?error=${encodeURIComponent(error.code==="PGRST202"||error.code==="42883"?"Workspace deletion is not installed. Apply the latest database migration first.":error.message||"The workspace could not be deleted.")}#delete-workspace`);
 }
 revalidatePath("/app");
 redirect("/app?workspaceDeleted=1");
}

export async function updateInboundSmsSettings(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"customer_management");
 const target=`/app/${slug}/settings/communications`;
 if(!canManageBusiness(role))redirect(`${target}?error=${encodeURIComponent("Only owners and admins can change inbound SMS settings.")}#inbound-sms`);
 const digits=text(formData,"inboundNumber").replace(/\D/g,"");
 const inboundNumber=digits.length===10?`+1${digits}`:digits.length===11&&digits.startsWith("1")?`+${digits}`:null;
 const autoReply=text(formData,"autoReply"),emergencyReply=text(formData,"emergencyReply");
 if(!inboundNumber||!autoReply||!emergencyReply)redirect(`${target}?error=${encodeURIComponent("Enter a valid U.S. SMS number and both reply messages.")}#inbound-sms`);
 const {error}=await supabase.from("business_inbound_sms_settings").upsert({business_id:business.id,enabled:formData.get("enabled")==="on",inbound_number_e164:inboundNumber,auto_reply_enabled:formData.get("autoReplyEnabled")==="on",email_alerts_enabled:formData.get("emailAlertsEnabled")==="on",auto_reply_body:autoReply,emergency_reply_body:emergencyReply,updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"business_id"});
 if(error){console.error("Inbound SMS settings update failed",{businessId:business.id,code:error.code});redirect(`${target}?error=${encodeURIComponent(error.code==="23505"?"That inbound number is already assigned to another workspace.":"Inbound SMS settings could not be saved. Apply the latest database migration first.")}#inbound-sms`);}
 revalidatePath(`/app/${slug}/settings`);
 redirect(`${target}?success=${encodeURIComponent("Inbound SMS settings saved.")}#inbound-sms`);
}

export async function updateMissedCallRecoverySettings(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"customer_management");
 if(!canManageBusiness(role))redirect(`/app/${slug}/settings?error=${encodeURIComponent("Only owners and admins can change missed-call recovery settings.")}#missed-call-recovery`);
 const phone=(key:string)=>{const digits=text(formData,key).replace(/\D/g,"");return !digits?null:digits.length===10?`+1${digits}`:digits.length===11&&digits.startsWith("1")?`+${digits}`:null;};
 const recoveryNumber=phone("recoveryNumber"),alertPhone=phone("alertPhone"),initialSms=text(formData,"initialSms"),aiInstructions=text(formData,"aiInstructions");
 if(!recoveryNumber||!initialSms||!aiInstructions)redirect(`/app/${slug}/settings?error=${encodeURIComponent("Enter a valid recovery number, initial text, and AI instructions.")}#missed-call-recovery`);
 const {error}=await supabase.from("business_missed_call_settings").upsert({business_id:business.id,enabled:formData.get("enabled")==="on",recovery_number_e164:recoveryNumber,initial_sms_body:initialSms,ai_enabled:formData.get("aiEnabled")==="on",ai_instructions:aiInstructions,booking_enabled:formData.get("bookingEnabled")==="on",alert_phone_e164:alertPhone,updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"business_id"});
 if(error){console.error("Missed-call settings update failed",{businessId:business.id,code:error.code});redirect(`/app/${slug}/settings?error=${encodeURIComponent(error.code==="42P01"||error.code==="PGRST205"?"Apply the missed-call recovery migration first.":"Missed-call recovery settings could not be saved.")}#missed-call-recovery`);}
 revalidatePath(`/app/${slug}/settings/communications`);redirect(`/app/${slug}/settings/communications?success=${encodeURIComponent("Missed-call recovery settings saved.")}#missed-call-recovery`);
}

export async function updateVoiceSettings(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"customer_management"),target=`/app/${slug}/settings/communications#voice`;
 if(!canManageBusiness(role))redirect(`${target}?error=${encodeURIComponent("Only owners and admins can change calling settings.")}`);
 const routingMode=text(formData,"routingMode"),recordingMode=text(formData,"recordingMode"),onCall=text(formData,"onCallEmployeeId")||null,fallback=text(formData,"fallbackEmployeeId")||null,timeout=Number(formData.get("ringTimeout"));
 if(!["ring_all","on_call"].includes(routingMode)||!["off","incoming","outgoing","all"].includes(recordingMode)||!Number.isInteger(timeout)||timeout<10||timeout>30||!text(formData,"missedSmsBody"))redirect(`${target}?error=${encodeURIComponent("Enter valid calling settings.")}`);
 const {error}=await supabase.from("business_voice_settings").upsert({business_id:business.id,enabled:formData.get("enabled")==="on",routing_mode:routingMode,on_call_employee_id:onCall,fallback_employee_id:fallback,ring_timeout_seconds:timeout,missed_call_sms_enabled:formData.get("missedSmsEnabled")==="on",missed_call_sms_body:text(formData,"missedSmsBody"),recording_mode:recordingMode,updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"business_id"});
 if(error){console.error("Voice settings update failed",{businessId:business.id,code:error.code});redirect(`${target}?error=${encodeURIComponent("Calling settings could not be saved. Apply the latest migration first.")}`)}
 const selected=[...new Set(formData.getAll("voiceStaff").map(String).filter(Boolean))];
 await supabase.from("voice_call_staff").update({enabled:false}).eq("business_id",business.id);
 const {data:employees}=selected.length?await supabase.from("employees").select("id,phone").eq("business_id",business.id).in("id",selected).eq("is_active",true):{data:[]};
 const normalize=(phone:string)=>{const digits=phone.replace(/\D/g,"");return digits.length===10?`+1${digits}`:digits.length===11&&digits.startsWith("1")?`+${digits}`:phone.startsWith("+")?phone:null};
 const rows=(employees??[]).map(employee=>({business_id:business.id,employee_id:employee.id,phone_e164:employee.phone?normalize(employee.phone):null,enabled:true})).filter((row):row is {business_id:string;employee_id:string;phone_e164:string;enabled:boolean}=>Boolean(row.phone_e164));
 if(rows.length){const {error:staffError}=await supabase.from("voice_call_staff").upsert(rows,{onConflict:"business_id,employee_id"});if(staffError)redirect(`${target}?error=${encodeURIComponent("Calling settings saved, but staff phones could not be updated.")}`)}
 revalidatePath(`/app/${slug}/settings/communications`);redirect(`${target}?success=${encodeURIComponent("Calling settings saved.")}`);
}

export async function updatePoolServiceSettings(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspace(slug);
 if(!canManageBusiness(role)||!hasIndustryCapability(business.industry_profile,"poolChemistryTracking"))redirect(`/app/${slug}/settings?error=${encodeURIComponent("Pool Service settings are available only to Pool Service owners and admins.")}#pool-service-settings`);
 const enabled=formData.getAll("chemistryFields").map(String).filter(key=>poolChemistryFields.some(([valid])=>valid===key));
 const number=(key:string,fallback:number)=>{const value=Number(text(formData,key));return Number.isFinite(value)?value:fallback};
 const {error}=await supabase.from("pool_service_settings").upsert({business_id:business.id,enabled_chemistry_fields:enabled,weather_alerts_enabled:formData.get("weatherEnabled")==="on",wind_threshold_mph:number("windThreshold",30),rain_threshold_inches:number("rainThreshold",1),heat_threshold_f:number("heatThreshold",110),freeze_threshold_f:number("freezeThreshold",32),updated_by:user.id},{onConflict:"business_id"});
 if(error)redirect(`/app/${slug}/settings?error=${encodeURIComponent(`Pool settings could not be saved (${error.code}).`)}#pool-service-settings`);
 const ranges=poolChemistryFields.map(([key])=>({business_id:business.id,field_key:key,minimum_value:text(formData,`${key}Min`)||null,maximum_value:text(formData,`${key}Max`)||null,consecutive_visits:Math.max(1,Math.min(10,number(`${key}Visits`,2)))}));
 const {error:rangeError}=await supabase.from("pool_chemistry_ranges").upsert(ranges,{onConflict:"business_id,field_key"});
 const lines=(key:string)=>[...new Set(text(formData,key).split(/\r?\n/).map(item=>item.trim()).filter(Boolean))].slice(0,100);
 const chemicals=lines("chemicals"),checklist=lines("checklist");
 await Promise.all([supabase.from("pool_chemical_catalog").update({active:false}).eq("business_id",business.id),supabase.from("pool_checklist_templates").update({active:false}).eq("business_id",business.id)]);
 const [{error:chemicalError},{error:checklistError}]=await Promise.all([
  chemicals.length?supabase.from("pool_chemical_catalog").upsert(chemicals.map((name,index)=>({business_id:business.id,name,active:true,sort_order:index})),{onConflict:"business_id,name"}):Promise.resolve({error:null}),
  checklist.length?supabase.from("pool_checklist_templates").upsert(checklist.map((label,index)=>({business_id:business.id,label,active:true,sort_order:index})),{onConflict:"business_id,label"}):Promise.resolve({error:null}),
 ]);
 if(rangeError||chemicalError||checklistError)redirect(`/app/${slug}/settings?error=${encodeURIComponent("Some Pool Service lists or ranges could not be saved.")}#pool-service-settings`);
 revalidatePath(`/app/${slug}/settings/pool-service`);redirect(`/app/${slug}/settings/pool-service?success=${encodeURIComponent("Pool Service settings saved.")}#pool-service-settings`);
}

export async function updateEmployeeNumbering(slug:string,formData:FormData){
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"team_management");
 if(!canManageBusiness(role))redirect(`/app/${slug}/settings?error=${encodeURIComponent("Only owners and admins can change employee numbering.")}#employee-numbering`);
 const value={autoAssignEnabled:formData.get("autoAssignEnabled")==="on",prefix:text(formData,"prefix"),startingNumber:Number(text(formData,"startingNumber")),nextNumber:Number(text(formData,"nextNumber")),minimumDigits:Number(text(formData,"minimumDigits")),allowManualOverride:formData.get("allowManualOverride")==="on"};
 const validationError=validateEmployeeNumbering(value);
 if(validationError)redirect(`/app/${slug}/settings?error=${encodeURIComponent(validationError)}#employee-numbering`);
 const {error}=await supabase.rpc("update_employee_numbering_settings",{p_business_id:business.id,p_auto_assign_enabled:value.autoAssignEnabled,p_prefix:value.prefix,p_starting_number:value.startingNumber,p_next_number:value.nextNumber,p_minimum_digits:value.minimumDigits,p_allow_manual_override:value.allowManualOverride});
 if(error){console.error("Employee numbering update failed",{businessId:business.id,code:error.code,message:error.message});const message=error.code==="23505"?"The next formatted employee number already belongs to an employee. Choose another next number.":error.code==="22023"?error.message:"Employee numbering settings could not be saved.";redirect(`/app/${slug}/settings?error=${encodeURIComponent(message)}#employee-numbering`);}
 revalidatePath(`/app/${slug}/settings`);revalidatePath(`/app/${slug}/team`);
 redirect(`/app/${slug}/settings/employees?success=${encodeURIComponent("Employee numbering settings saved.")}#employee-numbering`);
}

const coordinate=(formData:FormData,key:string)=>{
 const value=text(formData,key); if(!value)return null; const parsed=Number(value); return Number.isFinite(parsed)?parsed:NaN;
};
export async function updateRouteEndpoints(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"dispatch");
 if(!canManageBusiness(role))redirect(`/app/${slug}/settings?error=${encodeURIComponent("Only owners and admins can manage route endpoints.")}`);
 const technicianId=text(formData,"technicianId");
 const startMode=text(formData,"startMode"),endMode=text(formData,"endMode");
 const latitude=coordinate(formData,technicianId?"homeLatitude":"officeLatitude");
 const longitude=coordinate(formData,technicianId?"homeLongitude":"officeLongitude");
 if(Number.isNaN(latitude)||Number.isNaN(longitude)||(latitude===null)!==(longitude===null)){
  redirect(`/app/${slug}/settings?error=${encodeURIComponent("Enter a valid latitude and longitude pair.")}#route-endpoints`);
 }
 if(technicianId){
  const usesHome=startMode==="home"||endMode==="home";
  const customStartLatitude=coordinate(formData,"customStartLatitude"),customStartLongitude=coordinate(formData,"customStartLongitude");
  const customEndLatitude=coordinate(formData,"customEndLatitude"),customEndLongitude=coordinate(formData,"customEndLongitude");
  if((startMode==="custom"&&(!text(formData,"customStartAddress")||customStartLatitude===null||customStartLongitude===null||Number.isNaN(customStartLatitude)||Number.isNaN(customStartLongitude)))||(endMode==="custom"&&(!text(formData,"customEndAddress")||customEndLatitude===null||customEndLongitude===null||Number.isNaN(customEndLatitude)||Number.isNaN(customEndLongitude))))redirect(`/app/${slug}/settings?error=${encodeURIComponent("Custom endpoints require an address and verified coordinates.")}#route-endpoints`);
  const payload={
   business_id:business.id,technician_id:technicianId,start_mode:startMode||"inherit",end_mode:endMode||"inherit",
   home_label:text(formData,"homeLabel")||"Technician home",
   home_address:usesHome?text(formData,"homeAddress")||null:null,
   home_latitude:usesHome?latitude:null,home_longitude:usesHome?longitude:null,
   custom_start_label:startMode==="custom"?text(formData,"customStartLabel")||"Custom start":null,
   custom_start_address:startMode==="custom"?text(formData,"customStartAddress")||null:null,
   custom_start_latitude:startMode==="custom"?customStartLatitude:null,custom_start_longitude:startMode==="custom"?customStartLongitude:null,
   custom_end_label:endMode==="custom"?text(formData,"customEndLabel")||"Custom end":null,
   custom_end_address:endMode==="custom"?text(formData,"customEndAddress")||null:null,
   custom_end_latitude:endMode==="custom"?customEndLatitude:null,custom_end_longitude:endMode==="custom"?customEndLongitude:null,updated_by:user.id,
  };
  if(usesHome&&(!payload.home_address||latitude===null))redirect(`/app/${slug}/settings?error=${encodeURIComponent("A private home address and verified coordinates are required when routing from home.")}#route-endpoints`);
  const {error}=await supabase.from("technician_route_endpoint_overrides").upsert(payload,{onConflict:"business_id,technician_id"});
  if(error){console.error("Private technician endpoint update failed",{code:error.code,businessId:business.id,technicianId});redirect(`/app/${slug}/settings?error=${encodeURIComponent("Technician route endpoints could not be saved.")}#route-endpoints`);}
 }else{
  const usesOffice=startMode==="office"||endMode==="office";
  const customStartLatitude=coordinate(formData,"customStartLatitude"),customStartLongitude=coordinate(formData,"customStartLongitude");
  const customEndLatitude=coordinate(formData,"customEndLatitude"),customEndLongitude=coordinate(formData,"customEndLongitude");
  if((startMode==="custom"&&(!text(formData,"customStartAddress")||customStartLatitude===null||customStartLongitude===null||Number.isNaN(customStartLatitude)||Number.isNaN(customStartLongitude)))||(endMode==="custom"&&(!text(formData,"customEndAddress")||customEndLatitude===null||customEndLongitude===null||Number.isNaN(customEndLatitude)||Number.isNaN(customEndLongitude))))redirect(`/app/${slug}/settings?error=${encodeURIComponent("Custom endpoints require an address and verified coordinates.")}#route-endpoints`);
  const payload={business_id:business.id,start_mode:startMode||"first_job",end_mode:endMode||"last_job",
   office_label:text(formData,"officeLabel")||"Main office",office_address:usesOffice?text(formData,"officeAddress")||null:null,
   office_latitude:usesOffice?latitude:null,office_longitude:usesOffice?longitude:null,
   custom_start_label:startMode==="custom"?text(formData,"customStartLabel")||"Custom start":null,
   custom_start_address:startMode==="custom"?text(formData,"customStartAddress")||null:null,
   custom_start_latitude:startMode==="custom"?customStartLatitude:null,custom_start_longitude:startMode==="custom"?customStartLongitude:null,
   custom_end_label:endMode==="custom"?text(formData,"customEndLabel")||"Custom end":null,
   custom_end_address:endMode==="custom"?text(formData,"customEndAddress")||null:null,
   custom_end_latitude:endMode==="custom"?customEndLatitude:null,custom_end_longitude:endMode==="custom"?customEndLongitude:null,updated_by:user.id};
  if(usesOffice&&(!payload.office_address||latitude===null))redirect(`/app/${slug}/settings?error=${encodeURIComponent("An office address and verified coordinates are required when office routing is selected.")}#route-endpoints`);
  const {error}=await supabase.from("business_route_endpoint_defaults").upsert(payload,{onConflict:"business_id"});
  if(error){console.error("Business route endpoint update failed",{code:error.code,businessId:business.id});redirect(`/app/${slug}/settings?error=${encodeURIComponent("Business route defaults could not be saved.")}#route-endpoints`);}
 }
 revalidatePath(`/app/${slug}/settings`);revalidatePath(`/app/${slug}/dispatch`);
 redirect(`/app/${slug}/settings/operations?success=${encodeURIComponent("Route endpoints saved. Existing routes are marked stale.")}#route-endpoints`);
}
export async function updateRoutingPolicy(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"dispatch");
 if(!canManageBusiness(role))redirect(`/app/${slug}/settings?error=${encodeURIComponent("Only owners and admins can change routing policy.")}`);
 const defaultDuration=Number(text(formData,"defaultDuration")),lockMinutes=Number(text(formData,"lockMinutes"));
 if(!Number.isInteger(defaultDuration)||defaultDuration<1||defaultDuration>1440||!Number.isInteger(lockMinutes)||lockMinutes<0||lockMinutes>1440)redirect(`/app/${slug}/settings?error=${encodeURIComponent("Enter valid routing duration and lock-period values.")}#route-endpoints`);
 const {error}=await supabase.from("business_routing_policies").upsert({business_id:business.id,auto_dispatch_all_jobs:formData.get("autoDispatchAllJobs")==="on",enforce_technician_schedule_conflicts:formData.get("enforceTechnicianScheduleConflicts")==="on",default_service_duration_minutes:defaultDuration,imminent_job_lock_minutes:lockMinutes,scheduled_window_notifications_enabled:formData.get("scheduledWindowNotifications")==="on",en_route_notifications_enabled:formData.get("enRouteNotifications")==="on",proximity_eta_notifications_enabled:formData.get("proximityEtaNotifications")==="on",updated_by:user.id},{onConflict:"business_id"});
 if(error){console.error("Business routing policy update failed",{code:error.code,businessId:business.id});redirect(`/app/${slug}/settings?error=${encodeURIComponent("Routing policy could not be saved.")}#route-endpoints`);}
 revalidatePath(`/app/${slug}/settings`);revalidatePath(`/app/${slug}/dispatch`);
 redirect(`/app/${slug}/settings/operations?success=${encodeURIComponent("Routing policy saved.")}#route-endpoints`);
}

const stripeResult=(slug:string,kind:"success"|"error",message:string)=>`/app/${slug}/settings/billing?${kind}=${encodeURIComponent(message)}#payments`;
const taxResult=(slug:string,kind:"success"|"error",message:string)=>`/app/${slug}/settings/billing?${kind}=${encodeURIComponent(message)}#taxes`;

export async function updateInvoicePaymentOptions(slug:string,formData:FormData){
 const {supabase,business,role}=await requireFinancialWorkspace(slug);
 if(!canManageBusiness(role))redirect(stripeResult(slug,"error","Only owners and admins can change payment options."));
 const acceptCheck=formData.get("acceptCheck")==="on",acceptPhone=formData.get("acceptPayByPhone")==="on";
  const checkPayableTo=text(formData,"checkPayableTo"),paymentPhone=text(formData,"paymentPhone");
 if(acceptCheck&&!checkPayableTo)redirect(stripeResult(slug,"error","Enter who checks should be payable to."));
 if(acceptPhone&&!paymentPhone)redirect(stripeResult(slug,"error","Enter a phone number for phone payments."));
 const {error}=await supabase.from("business_billing_settings").upsert({
  business_id:business.id,accept_online_card:formData.get("acceptOnlineCard")==="on",
  accept_cash:formData.get("acceptCash")==="on",accept_check:acceptCheck,accept_pay_by_phone:acceptPhone,
  check_payable_to:checkPayableTo||null,payment_phone:paymentPhone||null,updated_at:new Date().toISOString(),
 },{onConflict:"business_id"});
 if(error){
  console.error("Invoice payment options update failed",{businessId:business.id,code:error.code,message:error.message,details:error.details,hint:error.hint});
  const message=["42703","PGRST204","PGRST205","42P01"].includes(error.code)
   ?"Billing settings are not installed in the database yet. Apply the latest billing migration, then try again."
   :error.code==="23514"
    ?"One of the payment settings failed validation. Review the payment fields, then try again."
    :"Invoice payment options could not be saved.";
  redirect(stripeResult(slug,"error",message));
 }
 revalidatePath(`/app/${slug}/settings`);
 redirect(stripeResult(slug,"success","Invoice payment options saved."));
}

export async function updateTaxSettings(slug:string,formData:FormData){
 const {supabase,business,role}=await requireFinancialWorkspace(slug);
 if(!canManageBusiness(role))redirect(taxResult(slug,"error","Only owners and admins can change tax settings."));
 const defaultTaxRate=text(formData,"defaultTaxRate");
 const defaultTaxRateBasisPoints=Math.round(Number(defaultTaxRate||0)*100);
 const taxCalculationMethod=text(formData,"taxCalculationMethod")==="automatic"?"automatic":"manual";
 const defaultStripeTaxCode=text(formData,"defaultStripeTaxCode")||null;
 const defaultAddonStripeTaxCode=text(formData,"defaultAddonStripeTaxCode")||null;
 const defaultServiceStripeTaxCode=text(formData,"defaultServiceStripeTaxCode")||null;
 const defaultDeliveryStripeTaxCode=text(formData,"defaultDeliveryStripeTaxCode")||null;
 if(!Number.isFinite(defaultTaxRateBasisPoints)||defaultTaxRateBasisPoints<0||defaultTaxRateBasisPoints>10000)redirect(taxResult(slug,"error","Enter a valid manual tax rate between 0% and 100%."));
 if(!validStripeTaxCode(defaultStripeTaxCode)||!validStripeTaxCode(defaultAddonStripeTaxCode)||!validStripeTaxCode(defaultServiceStripeTaxCode)||!validStripeTaxCode(defaultDeliveryStripeTaxCode))redirect(taxResult(slug,"error","Choose a classification from the Stripe Tax picker, or clear the optional override."));
 if(taxCalculationMethod==="automatic"){
  const {data:paymentAccount}=await supabase.from("business_payment_accounts").select("provider_account_id,onboarding_status,charges_enabled,payouts_enabled,disabled_reason,last_provider_error,capabilities").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
  const readiness=stripeAutomaticTaxReadiness(paymentAccount??null);
  if(readiness.status!=="ready")redirect(taxResult(slug,"error",readiness.message));
  const [{data:rentals,error:rentalError},{data:categories,error:categoryError},{data:addons,error:addonError},{data:setup,error:setupError},{data:delivery,error:deliveryError}]=await Promise.all([
   supabase.from("inventory_items").select("id,name,category_id,is_taxable,tax_code").eq("business_id",business.id).eq("active",true),
   supabase.from("rental_inventory_categories").select("id,tax_code").eq("business_id",business.id),
   supabase.from("job_addon_catalog").select("id,name,is_taxable,tax_code,is_active,customer_visible,visibility").eq("business_id",business.id).eq("is_active",true).eq("customer_visible",true).eq("visibility","public_future"),
   supabase.from("rental_setup_service_settings").select("enabled,taxable,tax_code").eq("business_id",business.id).maybeSingle(),
   supabase.from("delivery_fee_settings").select("enabled,delivery_taxable").eq("business_id",business.id).maybeSingle(),
  ]);
  if(rentalError||categoryError||addonError||setupError||deliveryError)redirect(taxResult(slug,"error","Published product, delivery, and add-on tax readiness could not be verified. Try again."));
  const categoryCodes=new Map((categories??[]).map((row:any)=>[row.id,row.tax_code]));
  const hasCode=(value:unknown)=>typeof value==="string"&&value.trim().length>0&&validStripeTaxCode(value);
  const missing=[...(rentals??[]).filter((item:any)=>(item.is_taxable??(formData.get("defaultInvoiceItemTaxable")!=="false"))&&!hasCode(item.tax_code)&&!hasCode(categoryCodes.get(item.category_id))&&!hasCode(defaultStripeTaxCode)).map((item:any)=>item.name),...(addons??[]).filter((item:any)=>item.is_taxable&&!hasCode(item.tax_code)&&!hasCode(defaultAddonStripeTaxCode)).map((item:any)=>item.name),...(setup?.enabled&&(setup.taxable??(formData.get("defaultInvoiceItemTaxable")!=="false"))&&!hasCode(setup.tax_code)&&!hasCode(defaultServiceStripeTaxCode)?["Setup and teardown"]:[]),...(delivery?.enabled&&delivery?.delivery_taxable&&!hasCode(defaultDeliveryStripeTaxCode)?["Delivery"]:[])];
  if(missing.length)redirect(taxResult(slug,"error",`Automatic tax cannot be enabled yet. Configure a classification for: ${missing.slice(0,6).join(", ")}${missing.length>6?`, and ${missing.length-6} more`:""}.`));
 }
 const {error}=await supabase.from("business_billing_settings").upsert({
  business_id:business.id,
  tax_enabled:formData.get("taxEnabled")==="on",
  tax_calculation_method:taxCalculationMethod,
  default_tax_rate_basis_points:defaultTaxRateBasisPoints,
  tax_display_mode:text(formData,"taxDisplayMode")==="inclusive"?"inclusive":"exclusive",
  default_invoice_item_taxable:text(formData,"defaultInvoiceItemTaxable")!=="false",
  default_stripe_tax_code:defaultStripeTaxCode,
  default_addon_stripe_tax_code:defaultAddonStripeTaxCode,
  default_service_stripe_tax_code:defaultServiceStripeTaxCode,
  default_delivery_stripe_tax_code:defaultDeliveryStripeTaxCode,
  updated_at:new Date().toISOString(),
 },{onConflict:"business_id"});
 if(error){
  console.error("Tax settings update failed",{businessId:business.id,code:error.code,message:error.message,details:error.details,hint:error.hint});
  const message=["42703","PGRST204","PGRST205","42P01"].includes(error.code)
   ?"Sales tax fields are not installed in the database yet. Apply the latest sales-tax migration, then try again."
   :error.code==="23514"
    ?"One of the sales tax settings failed validation. Review the tax fields, then try again."
    :"Tax settings could not be saved.";
  redirect(taxResult(slug,"error",message));
 }
 revalidatePath(`/app/${slug}/settings`);
 redirect(taxResult(slug,"success","Tax settings saved."));
}

function paymentSetupUrl(slug:string,kind:"error"|"success",message:string){
 return `/app/${encodeURIComponent(slug)}/setup/payments?${kind}=${encodeURIComponent(message)}`;
}
export async function connectStripe(slug:string,formData?:FormData){
 const {business,role}=await requireWorkspace(slug);
 if(role!=="owner"&&role!=="admin")redirect(paymentSetupUrl(slug,"error","Only owners and admins can manage payments."));
 if(formData?.get("feeDisclosure")!=="on")redirect(paymentSetupUrl(slug,"error","Review the payment fees before continuing."));
 let destination:string;
 try{
  const admin=getSupabaseAdmin();
  if(!admin)throw new PaymentSetupError("Payment setup is temporarily unavailable.");
  const session=await createSupabaseServerClient();
  const {error:ackError}=await session.rpc("acknowledge_payment_fees",{p_business:business.id});
  if(ackError)throw new PaymentSetupError("Payment fee acknowledgment could not be saved.");
  const stripe=stripeClient();
  const account=await prepareStripeAccount(session,admin,stripe,business.id);
  destination=await stripeAccountDestination(account,slug,stripe);
 }catch(error){
  redirect(paymentSetupUrl(slug,"error",error instanceof PaymentSetupError?error.message:"Payment setup could not be opened. Please retry or contact support."));
 }
 redirect(destination);
}
export async function viewStripeAccount(slug:string){
 const {supabase,business,role}=await requireWorkspace(slug);
 if(role!=="owner"&&role!=="admin")redirect(paymentSetupUrl(slug,"error","Only owners and admins can manage payments."));
 const {data}=await supabase.from("business_payment_accounts").select("provider_account_id").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 if(!data?.provider_account_id)redirect(paymentSetupUrl(slug,"error","No payment account is connected."));
 let destination:string;
 try{
  const admin=getSupabaseAdmin();if(!admin)throw new PaymentSetupError("Payment setup is unavailable.");
  const stripe=stripeClient();
  const account=await refreshMappedStripeAccount(admin,stripe,business.id,data.provider_account_id);
  destination=await stripeAccountDestination(account,slug,stripe,true);
 }catch{redirect(paymentSetupUrl(slug,"error","The payment account could not be opened. Please retry or contact support."));}
 redirect(destination);
}
export async function refreshStripeStatus(slug:string){
 const {supabase,business,role}=await requireFinancialWorkspace(slug);
 if(role!=="owner"&&role!=="admin")redirect(paymentSetupUrl(slug,"error","Only owners and admins can manage payments."));
 const {data}=await supabase.from("business_payment_accounts").select("provider_account_id").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 if(!data?.provider_account_id)redirect(paymentSetupUrl(slug,"error","No payment account is connected."));
 try{
  const admin=getSupabaseAdmin();if(!admin)throw new PaymentSetupError("Payment setup is unavailable.");
  await refreshMappedStripeAccount(admin,stripeClient(),business.id,data.provider_account_id);
 }catch{redirect(paymentSetupUrl(slug,"error","Payment status could not be refreshed. Please retry."));}
 revalidatePath(`/app/${slug}/setup/payments`);
 redirect(paymentSetupUrl(slug,"success","Payment status refreshed."));
}

export async function disconnectStripe(slug:string,formData:FormData){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"invoices");
 if(!canManageBusiness(role))redirect(stripeResult(slug,"error","Only owners and admins can disconnect Stripe"));
 if(text(formData,"confirmation")!=="DISCONNECT")redirect(stripeResult(slug,"error","Type DISCONNECT to confirm"));
 const {data:paymentAccount}=await supabase.from("business_payment_accounts").select("provider_account_id")
  .eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 if(!paymentAccount?.provider_account_id)redirect(stripeResult(slug,"error","No Stripe account is connected"));
 try{
  const stripe=stripeClient();
  await stripe.accounts.del(paymentAccount.provider_account_id);
  const {error}=await supabase.from("business_payment_accounts").update({
   provider_account_id:null,onboarding_status:"disabled",charges_enabled:false,payouts_enabled:false,
   details_submitted:false,requirements_currently_due:[],requirements_eventually_due:[],
   requirements_past_due:[],disabled_reason:"disconnected_by_business",capabilities:{},
   disconnected_at:new Date().toISOString(),last_provider_sync_at:new Date().toISOString(),last_provider_error:null,
  }).eq("business_id",business.id).eq("provider","stripe").eq("provider_account_id",paymentAccount.provider_account_id);
  if(error)throw new Error(`Disconnected account state could not be saved (${error.code}).`);
 }catch(error){
  const detail=stripeProviderError(error);
  console.error("Stripe Connect disconnect failed",{businessId:business.id,accountId:paymentAccount.provider_account_id,...detail});
  redirect(stripeResult(slug,"error",`Stripe disconnect failed: ${detail.message}`));
 }
 redirect(stripeResult(slug,"success","Stripe disconnected"));
}
