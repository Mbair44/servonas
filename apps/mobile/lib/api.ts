import {mobileMessagingAccessResponseSchema} from "@servonas/shared";
import {dashboardTechniciansResponseSchema} from "@servonas/shared";
import {mobileDashboardContextResponseSchema,mobileUpcomingBookingsResponseSchema,type MobileUpcomingBookings} from "@servonas/shared";
import {
  addJobNoteResponseSchema,
  jobDetailResponseSchema,
  meResponseSchema,
  ownerManagerDashboardResponseSchema,
  technicianHomeResponseSchema,
  type JobDetailData,
  type MeResponse,
  type OwnerManagerDashboardData,
  type TechnicianHomeData,
  type AddJobNoteRequest,
  type TransitionJobStatusRequest,type TransitionJobStatusData,
  type MobileJobsListData,
  type MobileJobsRange,
  mobileJobsListResponseSchema,
  mobileConversationListResponseSchema,mobileConversationMessagesResponseSchema,
  sendConversationMessageResponseSchema,prepareConversationAttachmentResponseSchema,markConversationReadResponseSchema,transitionJobStatusResponseSchema,type SendConversationMessageRequest,type PrepareConversationAttachmentRequest,
  type MobileConversationListData,type MobileConversationMessagesData,
  mobileTimekeepingResponseSchema,type MobileTimekeepingData,
  mobileEmployeeTimecardResponseSchema,type MobileEmployeeTimecardData,
  mobileClockInResponseSchema,mobileClockOutResponseSchema,mobileStartBreakResponseSchema,mobileEndBreakResponseSchema,
  type MobileClockInData,type MobileClockOutData,type MobileStartBreakData,type MobileEndBreakData,
  mobileCustomerSearchResponseSchema,mobileCustomerCreateResponseSchema,type MobileCustomerSearchData,type MobileCustomerCreateRequest,
  mobileCatalogResponseSchema,type MobileCatalogData,mobileCustomerAddressesResponseSchema,type MobileCustomerAddressesData,
  mobileApiPaths,mobileBookingConfigResponseSchema,type MobileBookingConfigData,
  mobileAssignableEmployeesResponseSchema,type MobileAssignableEmployeesData,
  mobileRentalAvailabilityPreviewResponseSchema,mobileRentalQuotePreviewResponseSchema,type MobileRentalAvailabilityPreviewData,type MobileRentalAvailabilityPreviewRequest,type MobileRentalQuotePreviewData,type MobileRentalQuotePreviewRequest,
  mobileRentalBookingResponseSchema,type MobileRentalBookingRequest,type MobileRentalBookingData,
  mobileServiceJobCreateResponseSchema,mobileServiceJobPreviewResponseSchema,type MobileServiceJobCreateRequest,type MobileServiceJobCreateData,type MobileServiceJobPreviewRequest,type MobileServiceJobPreviewData,
} from "@servonas/shared";
import { supabase } from "./supabase";
import {bookingListResponseSchema,type BookingListFilters,type BookingListPage} from "@servonas/shared";
import {mobileRentalDetailResponseSchema,type MobileRentalDetail} from "@servonas/shared";
export function mobileRentalDetail(businessId:string,kind:"booking"|"job",id:string,assigned:boolean,signal?:AbortSignal):Promise<MobileRentalDetail|null>{
  return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/rental-details/${kind}/${encodeURIComponent(id)}${assigned?"?scope=assigned":""}`,mobileRentalDetailResponseSchema,signal);
}
export function mobileTransitionRentalOperation(businessId:string,jobId:string,operationId:string,input:{status:string;requestId:string}){
  const schema={parse:(body:unknown)=>{const value=body as {data?:{status:string;attention:boolean}};if(!value.data||typeof value.data.attention!=="boolean")throw Error("Invalid operation response");return {data:value.data};}};
  return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}/operations/${encodeURIComponent(operationId)}`,input,schema);
}
export function mobileSaveRentalChecklist(businessId:string,jobId:string,operationId:string,input:{key:string;quantity:number;damaged:number;notes:string}){
  const schema={parse:(body:unknown)=>{const value=body as {data?:{saved:boolean}};if(!value.data?.saved)throw Error("Invalid checklist response");return {data:value.data};}};
  return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}/operations/${encodeURIComponent(operationId)}/checklist`,input,schema);
}
export class MobileApiError extends Error{constructor(public status:number,message:string,public details?:unknown){super(message)}}
const baseUrl=process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/$/,"");
export async function mobileBookingList(businessId:string,filters:BookingListFilters,signal?:AbortSignal):Promise<BookingListPage>{
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(filters))if(value!==undefined&&value!==null&&value!=="")params.set(key,String(value));
  return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/booking-list?${params}`,bookingListResponseSchema,signal);
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Gives support a non-sensitive contract reference without ever displaying a
 * bearer token, response body, note content, or customer data on the device.
 */
function invalidResponseMessage(body:unknown,error:unknown,kind:"mobile"|"note"){
  const reference=body&&typeof body==="object"&&uuid.test(String((body as {requestId?:unknown}).requestId??""))
    ? String((body as {requestId:string}).requestId) : null;
  const issue=error&&typeof error==="object"&&Array.isArray((error as {issues?:unknown}).issues)
    ? (error as {issues:{path?:unknown}[]}).issues[0] : null;
  const path=Array.isArray(issue?.path)&&issue.path.every(segment=>typeof segment==="string"||typeof segment==="number")
    ? issue.path.join(".") : null;
  return `Servonas returned an invalid ${kind} response${path?` (${path})`:""}.${reference?` Reference: ${reference}.`:" Please try again."}`;
}

async function mobileGet<T>(path:string,schema:{parse:(value:unknown)=>{data:T}},signal?:AbortSignal,expectedUserId?:string):Promise<T>{
  if(!baseUrl)throw new MobileApiError(0,"Mobile API URL is not configured.");
  const {data:{session}}=await supabase.auth.getSession();
  if(!session||expectedUserId&&session.user.id!==expectedUserId)throw new MobileApiError(401,"Your session has expired.");
  let response:Response;
  try{response=await fetch(`${baseUrl}${path}`,{headers:{Authorization:`Bearer ${session.access_token}`},signal});}
  catch{throw new MobileApiError(0,"Network unavailable. Check your connection and try again.");}
  const body:unknown=await response.json().catch(()=>null);
  if(!response.ok)throw new MobileApiError(response.status,(body as any)?.error?.message||"Unable to load mobile data.",(body as any)?.error?.details);
  try{return schema.parse(body).data;}catch(error){throw new MobileApiError(0,invalidResponseMessage(body,error,"mobile"));}
}

export async function mobileMe(signal?:AbortSignal):Promise<MeResponse["data"]>{return mobileGet("/api/v1/mobile/me",meResponseSchema,signal);}
export async function ownerManagerHome(businessId:string,signal?:AbortSignal):Promise<OwnerManagerDashboardData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/owner-home`,ownerManagerDashboardResponseSchema,signal);}
export async function technicianHome(businessId:string,signal?:AbortSignal):Promise<TechnicianHomeData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/employee-home`,technicianHomeResponseSchema,signal);}
export async function mobileJobs(businessId:string,range:MobileJobsRange,signal?:AbortSignal,scope:"all"|"assigned"="assigned",filter?:"unassigned"|"pending-bookings"):Promise<MobileJobsListData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs?range=${range}&scope=${scope}&limit=100${filter?`&filter=${filter}`:""}`,mobileJobsListResponseSchema,signal);}
export async function mobileTimekeeping(businessId:string,signal?:AbortSignal):Promise<MobileTimekeepingData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/timekeeping`,mobileTimekeepingResponseSchema,signal);}
export async function mobileEmployeeTimecard(businessId:string,periodId?:string,signal?:AbortSignal):Promise<MobileEmployeeTimecardData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/timekeeping/timecards${periodId?`?periodId=${encodeURIComponent(periodId)}`:""}`,mobileEmployeeTimecardResponseSchema,signal);}
export async function mobileClockIn(businessId:string,requestId:string):Promise<MobileClockInData>{return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/timekeeping/clock-in`,{requestId},mobileClockInResponseSchema);}
export async function mobileClockOut(businessId:string,requestId:string):Promise<MobileClockOutData>{return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/timekeeping/clock-out`,{requestId},mobileClockOutResponseSchema);}
export async function mobileStartBreak(businessId:string,requestId:string,paid:boolean):Promise<MobileStartBreakData>{return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/timekeeping/start-break`,{requestId,paid},mobileStartBreakResponseSchema);}
export async function mobileEndBreak(businessId:string,requestId:string):Promise<MobileEndBreakData>{return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/timekeeping/end-break`,{requestId},mobileEndBreakResponseSchema);}
export async function jobDetail(businessId:string,jobId:string,signal?:AbortSignal,assigned=false):Promise<JobDetailData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}?electrical=1&manifest=1&completionCharge=1&detailView=1${assigned?"&scope=assigned":""}`,jobDetailResponseSchema,signal);}
export async function conversations(businessId:string,cursor?:string,signal?:AbortSignal):Promise<MobileConversationListData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/conversations?limit=25${cursor?`&cursor=${encodeURIComponent(cursor)}`:""}`,mobileConversationListResponseSchema,signal);}
export async function conversationMessages(businessId:string,key:string,cursor?:string,signal?:AbortSignal):Promise<MobileConversationMessagesData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/conversations/${encodeURIComponent(key)}/messages?limit=50${cursor?`&cursor=${encodeURIComponent(cursor)}`:""}`,mobileConversationMessagesResponseSchema,signal);}
export async function sendConversationMessage(businessId:string,key:string,input:SendConversationMessageRequest){if(!baseUrl)throw new MobileApiError(0,"Mobile API URL is not configured.");const {data:{session}}=await supabase.auth.getSession();if(!session)throw new MobileApiError(401,"Your session has expired.");let response:Response;try{response=await fetch(`${baseUrl}/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/conversations/${encodeURIComponent(key)}/messages`,{method:"POST",headers:{Authorization:`Bearer ${session.access_token}`,"content-type":"application/json"},body:JSON.stringify(input)});}catch{throw new MobileApiError(0,"Send confirmation was interrupted. Retry uses the same request ID; check the conversation before sending another message.");}const body:unknown=await response.json().catch(()=>null);if(!response.ok)throw new MobileApiError(response.status,(body as any)?.error?.message||"Message could not be submitted.");return sendConversationMessageResponseSchema.parse(body).data;}
async function mobilePost<T>(path:string,input:unknown,schema:{parse:(value:unknown)=>{data:T}}):Promise<T>{if(!baseUrl)throw new MobileApiError(0,"Mobile API URL is not configured.");const {data:{session}}=await supabase.auth.getSession();if(!session)throw new MobileApiError(401,"Your session has expired.");let response:Response;try{response=await fetch(`${baseUrl}${path}`,{method:"POST",headers:{Authorization:`Bearer ${session.access_token}`,"content-type":"application/json"},body:JSON.stringify(input)});}catch{throw new MobileApiError(0,"Network unavailable. Please try again.");}const body:unknown=await response.json().catch(()=>null);if(!response.ok)throw new MobileApiError(response.status,(body as any)?.error?.message||"The request could not be completed.",(body as any)?.error?.details);try{return schema.parse(body).data;}catch{throw new MobileApiError(0,"Servonas returned an invalid mobile response. Please try again.");}}
export async function prepareConversationAttachment(businessId:string,input:PrepareConversationAttachmentRequest):Promise<{attachmentId:string;bucket:"customer-message-media";path:string;uploadToken:string}>{return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/conversation-attachments`,input,prepareConversationAttachmentResponseSchema);}
export async function markMobileConversationRead(businessId:string,key:string){return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/conversations/${encodeURIComponent(key)}/read`,{},markConversationReadResponseSchema);}
export async function addJobNote(businessId:string,jobId:string,input:AddJobNoteRequest){
  if(!baseUrl)throw new MobileApiError(0,"Mobile API URL is not configured.");
  const {data:{session}}=await supabase.auth.getSession();
  if(!session)throw new MobileApiError(401,"Your session has expired.");
  let response:Response;
  try {
    response=await fetch(`${baseUrl}/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}/notes`,{
      method:"POST",
      headers:{Authorization:`Bearer ${session.access_token}`,"content-type":"application/json"},
      body:JSON.stringify(input),
    });
  } catch {
    throw new MobileApiError(0,"Network unavailable. Check your connection and try again.");
  }
  const body:unknown=await response.json().catch(()=>null);
  if(!response.ok)throw new MobileApiError(response.status,(body as any)?.error?.message||"Unable to add note.");
  try{return addJobNoteResponseSchema.parse(body).data;}
  catch(error){throw new MobileApiError(0,invalidResponseMessage(body,error,"note"));}
}
export async function transitionJobStatus(businessId:string,jobId:string,input:TransitionJobStatusRequest):Promise<TransitionJobStatusData>{
  return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}/status`,input,transitionJobStatusResponseSchema);
}
export async function mobileCustomers(businessId:string,q="",offset=0,signal?:AbortSignal):Promise<MobileCustomerSearchData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/customers?q=${encodeURIComponent(q)}&offset=${offset}`,mobileCustomerSearchResponseSchema,signal);}
export async function createMobileCustomer(businessId:string,input:MobileCustomerCreateRequest){return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/customers`,input,mobileCustomerCreateResponseSchema);}
export async function mobileBookingCatalog(businessId:string,signal?:AbortSignal):Promise<MobileCatalogData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/catalog`,mobileCatalogResponseSchema,signal);}
export async function mobileBookingConfig(businessId:string,signal?:AbortSignal):Promise<MobileBookingConfigData>{return mobileGet(mobileApiPaths.bookingConfig.replace(":businessId",encodeURIComponent(businessId)),mobileBookingConfigResponseSchema,signal);}
export async function mobileAssignableEmployees(businessId:string,signal?:AbortSignal):Promise<MobileAssignableEmployeesData>{return mobileGet(mobileApiPaths.assignableEmployees.replace(":businessId",encodeURIComponent(businessId)),mobileAssignableEmployeesResponseSchema,signal);}
export async function mobileRentalAvailabilityPreview(businessId:string,input:MobileRentalAvailabilityPreviewRequest):Promise<MobileRentalAvailabilityPreviewData>{return mobilePost(mobileApiPaths.rentalAvailabilityPreview.replace(":businessId",encodeURIComponent(businessId)),input,mobileRentalAvailabilityPreviewResponseSchema);}
export function mobileRentalQuotePreview(businessId:string,input:MobileRentalQuotePreviewRequest):Promise<MobileRentalQuotePreviewData>;
export function mobileRentalQuotePreview(businessId:string,input:Omit<MobileRentalQuotePreviewRequest,"setupProductIds">&{setupProductIds?:string[]}):Promise<MobileRentalQuotePreviewData>;
export function mobileRentalQuotePreview(businessId:string,input:MobileRentalQuotePreviewRequest|Omit<MobileRentalQuotePreviewRequest,"setupProductIds">&{setupProductIds?:string[]}):Promise<MobileRentalQuotePreviewData>{return mobilePost(mobileApiPaths.rentalQuotePreview.replace(":businessId",encodeURIComponent(businessId)),input,mobileRentalQuotePreviewResponseSchema);}
export async function mobileRentalBooking(businessId:string,input:MobileRentalBookingRequest):Promise<MobileRentalBookingData>{return mobilePost(mobileApiPaths.rentalBooking.replace(":businessId",encodeURIComponent(businessId)),input,mobileRentalBookingResponseSchema);}
export async function mobileServiceJobPreview(businessId:string,input:MobileServiceJobPreviewRequest):Promise<MobileServiceJobPreviewData>{return mobilePost(mobileApiPaths.serviceJobPreview.replace(":businessId",encodeURIComponent(businessId)),input,mobileServiceJobPreviewResponseSchema);}
export async function createMobileServiceJob(businessId:string,input:MobileServiceJobCreateRequest):Promise<MobileServiceJobCreateData>{return mobilePost(mobileApiPaths.serviceJobCreate.replace(":businessId",encodeURIComponent(businessId)),input,mobileServiceJobCreateResponseSchema);}
export async function mobileCustomerAddresses(businessId:string,customerId:string,signal?:AbortSignal):Promise<MobileCustomerAddressesData>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/customers/${encodeURIComponent(customerId)}/addresses`,mobileCustomerAddressesResponseSchema,signal);}

import type {BookingNotificationSettings,MobileBookingNoticeDetail} from "@servonas/shared";
const noticeSchema={parse:(body:unknown)=>{
 const envelope=body as {data?:MobileBookingNoticeDetail};
 if(!envelope?.data||!["rental","service"].includes(envelope.data.kind)||typeof envelope.data.id!=="string")throw Error("Invalid booking");
 return envelope as {data:MobileBookingNoticeDetail};
}};
const noticeSettingsSchema={parse:(body:unknown)=>{
 const envelope=body as {data?:BookingNotificationSettings},d=envelope?.data;
 if(!d||typeof d.receiveNewBookings!=="boolean"||typeof d.privacyMode!=="boolean"||typeof d.managerEnabled!=="boolean")throw Error("Invalid settings");
 return envelope as {data:BookingNotificationSettings};
}};
export function mobileBookingNotice(businessId:string,kind:"rental"|"service",id:string,signal?:AbortSignal){
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/booking-notifications/${kind}/${encodeURIComponent(id)}`,noticeSchema,signal);
}
export function mobileBookingSettings(businessId:string,signal?:AbortSignal){
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/booking-notification-settings`,noticeSettingsSchema,signal);
}
export function saveMobileBookingSettings(businessId:string,input:Partial<Pick<BookingNotificationSettings,"receiveNewBookings"|"privacyMode">>){
 return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/booking-notification-settings`,input,noticeSettingsSchema);
}

import {rentalCompletionPreviewResponseSchema,rentalCompletionResponseSchema,type RentalCompletionRequest} from "@servonas/shared";
export function mobileRentalCompletionPreview(businessId:string,jobId:string,signal?:AbortSignal){
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}/rental-completion`,rentalCompletionPreviewResponseSchema,signal);
}
export function mobileCompleteRental(businessId:string,jobId:string,input:RentalCompletionRequest){
 return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}/rental-completion`,input,rentalCompletionResponseSchema);
}

export async function mobileDashboardBookings(businessId:string,signal?:AbortSignal):Promise<MobileUpcomingBookings>{return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/dashboard-bookings`,mobileUpcomingBookingsResponseSchema,signal);}

export async function mobileDashboardContext(businessId:string,jobId:string,signal?:AbortSignal){return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}/dashboard-context`,mobileDashboardContextResponseSchema,signal);}

import {dashboardPreferenceResponseSchema,type DashboardPreference} from "@servonas/shared";
export async function getDashboardPreferences(businessId:string,userId:string):Promise<DashboardPreference>{
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/dashboard-preferences`,dashboardPreferenceResponseSchema,undefined,userId);
}
export async function saveDashboardPreferences(businessId:string,layout:DashboardPreference["layout"],expectedRevision:number|null,userId:string):Promise<DashboardPreference>{
 if(!baseUrl)throw new MobileApiError(0,"Mobile API URL is not configured.");
 const {data:{session}}=await supabase.auth.getSession();
 if(!session||session.user.id!==userId)throw new MobileApiError(401,"Your session has expired.");
 let response:Response;
 try{response=await fetch(`${baseUrl}/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/dashboard-preferences`,{
  method:"PUT",headers:{Authorization:`Bearer ${session.access_token}`,"content-type":"application/json"},body:JSON.stringify({schemaVersion:1,layout,expectedRevision})
 });}catch{throw new MobileApiError(0,"Network unavailable.");}
 const body:unknown=await response.json().catch(()=>null);
 if(!response.ok)throw new MobileApiError(response.status,(body as any)?.error?.message||"Unable to save dashboard preferences.");
 try{return dashboardPreferenceResponseSchema.parse(body).data;}catch{throw new MobileApiError(0,"Invalid dashboard response.");}
}

import {mobileFinancialDashboardResponseSchema,type MobileFinancialDashboard} from "@servonas/shared";
export async function mobileDashboardFinancials(businessId:string,userId:string,signal?:AbortSignal):Promise<MobileFinancialDashboard>{
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/dashboard-financials`,mobileFinancialDashboardResponseSchema,signal,userId);
}

export async function mobileDashboardTechnicians(businessId:string,signal?:AbortSignal){
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/dashboard-technicians`,dashboardTechniciansResponseSchema,signal);
}

import {assignedRentalOperationResponseSchema,assignedRentalOperationListResponseSchema,assignedRentalOperationSavedSchema} from "@servonas/shared";
export function mobileAssignedOperations(businessId:string,range:"today"|"upcoming"|"past",signal?:AbortSignal){
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/rental-operations?range=${range}`,assignedRentalOperationListResponseSchema,signal);
}
export function mobileAssignedOperation(businessId:string,id:string,signal?:AbortSignal){
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/rental-operations/${encodeURIComponent(id)}`,assignedRentalOperationResponseSchema,signal);
}
export function mobileRecordOperationReturn(businessId:string,id:string,input:RentalCompletionRequest){
 return mobilePost(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/rental-operations/${encodeURIComponent(id)}/return`,input,assignedRentalOperationSavedSchema);
}

export async function mobileSubscriptionStatus(businessId:string,signal?:AbortSignal){
 const schema={parse:(body:unknown)=>{
  const value=body as {data?:{plan?:unknown;status?:unknown;complimentary?:unknown;complimentaryEndsAt?:unknown;billingStatus?:unknown}};
  if(!value.data||(value.data.plan!==null&&typeof value.data.plan!=="string")||
   (value.data.status!==null&&typeof value.data.status!=="string"))throw Error("Invalid subscription status.");
  return {data:{plan:value.data.plan as string|null,status:value.data.status as string|null,billingStatus:typeof value.data.billingStatus==="string"?value.data.billingStatus:null,complimentary:value.data.complimentary===true,complimentaryEndsAt:typeof value.data.complimentaryEndsAt==="string"?value.data.complimentaryEndsAt:null}};
 }};
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/subscription`,schema,signal);
}

export async function mobileMessagingAccess(businessId:string,signal?:AbortSignal){
 return mobileGet(`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/messaging-access`,mobileMessagingAccessResponseSchema,signal);
}

import {assignmentContextResponse,assignmentAvailabilityResponse,assignmentResultResponse,type AssignmentRequest,type AssignmentTarget} from "@servonas/shared";
const assignmentPath=(businessId:string,jobId:string)=>`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}/jobs/${encodeURIComponent(jobId)}/technician-assignment`;
export const mobileAssignmentContext=(businessId:string,jobId:string,signal?:AbortSignal)=>mobileGet(assignmentPath(businessId,jobId),assignmentContextResponse,signal);
export const mobileAssignmentAvailability=(businessId:string,jobId:string,target:AssignmentTarget,technicianId:string,signal?:AbortSignal)=>
  mobileGet(assignmentPath(businessId,jobId)+`?target=${target}&technicianId=${encodeURIComponent(technicianId)}`,assignmentAvailabilityResponse,signal);
export const mobileSaveAssignment=(businessId:string,jobId:string,input:AssignmentRequest)=>mobilePost(assignmentPath(businessId,jobId),input,assignmentResultResponse);
