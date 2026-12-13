import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

type TokenResponse={access_token?:string;refresh_token?:string;expires_in?:number;token_type?:string;scope?:string;error?:string;error_description?:string};
type GoogleLocation={name?:string;title?:string};
type GoogleApiErrorPayload={error?:{message?:string;status?:string;code?:number;details?:{[key:string]:unknown}[]}};
type GoogleBusinessAccountsResponse={accounts?:{name?:string}[]};
type GoogleBusinessLocationsResponse={locations?:GoogleLocation[]};
type GoogleBusinessConnectionStatus="connected"|"reauthorization_required"|"oauth_connected"|"account_discovery_pending"|"account_discovery_rate_limited";
type GoogleBusinessRequestContext={googleBusinessOperationId:string;stage:string;businessId:string;businessSlug?:string|null;accountId?:string|null;locationId?:string|null;retryAttempt?:number;requestCounter?:{current:number}};
type GoogleBusinessDiscoveryContext={googleBusinessOperationId:string;businessId:string;businessSlug?:string|null;actorUserId:string;stage:string;force?:boolean;businessName:string;knownAccountId?:string|null};
type GoogleBusinessDiscoveryCacheEntry={expiresAt:number;result:GoogleBusinessDiscoveryResult};
type GoogleBusinessDiscoveryPersistInput={businessId:string;connectedBy:string;refreshToken:string;status:GoogleBusinessConnectionStatus;googleAccountId?:string|null;googleLocationId?:string|null;locationTitle?:string|null;lastDiscoveryAttemptAt?:string|null;lastDiscoverySuccessAt?:string|null;retryAfterAt?:string|null;lastDiscoveryErrorCode?:string|null;lastDiscoveryErrorMessage?:string|null;discoveryRetryAttemptCount?:number;discoveryOperationId?:string|null;discoveryRetrySource?:string|null;discoveryRateLimitType?:string|null;discoveryDiagnostics?:Record<string,unknown>;};
export type GoogleBusinessPersistenceMetadata={persistenceType:"supabase";tableName:"business_google_profile_connections";endpointPath:"/rest/v1/business_google_profile_connections";method:"GET"|"POST";operation:"select"|"update"|"upsert";conflictKey:"business_id";httpStatus:number|null;databaseErrorCode:string|null;safeErrorMessage:string;};

export class GoogleBusinessTokenExchangeError extends Error {
 constructor(message:string,readonly httpStatus:number,readonly googleErrorCode:string|null){super(message);this.name="GoogleBusinessTokenExchangeError";}
}

export type GoogleBusinessFailureKind="authentication"|"permission"|"rate_limit"|"temporary_provider"|"provider";
export const googleBusinessFailureKind=(error:unknown):GoogleBusinessFailureKind=>{
 if(error instanceof GoogleBusinessTokenExchangeError)return error.googleErrorCode==="invalid_grant"?"authentication":"provider";
 if(error instanceof GoogleBusinessApiError){if(error.httpStatus===401)return "authentication";if(error.httpStatus===403)return "permission";if(error.httpStatus===429)return "rate_limit";if(error.httpStatus>=500)return "temporary_provider";}
 return "provider";
};
export const googleBusinessUserMessage=(error:unknown)=>{
 switch(googleBusinessFailureKind(error)){
  case "authentication":return "Google authorization expired or was rejected. Reconnect Google Business Profile, then sync again.";
  case "permission":return "The connected Google account cannot access this Business Profile location. Grant Business Profile access or reconnect the account.";
  case "rate_limit":return "Google is temporarily rate limiting review requests. Try again later; existing reviews are unchanged.";
  case "temporary_provider":return "Google Business Profile is temporarily unavailable. Servonas retried the request; existing reviews are unchanged. Try again later.";
  default:return error instanceof Error&&error.message?error.message:"Google review synchronization failed. Existing reviews are unchanged.";
 }
};

export class GoogleBusinessApiError extends Error {
 constructor(message:string,readonly httpStatus:number,readonly service:string,readonly endpoint:string,readonly retryAfter:string|null,readonly googleStatus:string|null,readonly googleCode:number|null,readonly diagnostics:Record<string,unknown>={}){super(message);this.name="GoogleBusinessApiError";}
}

export class GoogleBusinessPersistenceError extends Error {
 constructor(message:string,readonly metadata:GoogleBusinessPersistenceMetadata){super(message);this.name="GoogleBusinessPersistenceError";}
}

export type GoogleProfileReview={reviewId:string;author:string;authorUri:string|null;rating:number;text:string;publishedAt:string|null;reply:string|null;replyUpdatedAt:string|null};
export type GoogleProfileReviews={rating:number;reviewCount:number;reviews:GoogleProfileReview[]};
export type GoogleBusinessLocationMatch={accountId:string;locationId:string;title:string};
export type GoogleBusinessDiscoveryResult={status:GoogleBusinessConnectionStatus;location:GoogleBusinessLocationMatch|null;locations:GoogleBusinessLocationMatch[];rateLimited:boolean;retryAfter:string|null;retryInfoSeconds:number|null;diagnostics:Record<string,unknown>;userMessage:string;duplicateAccountRequests:number;accountManagementCalls:number;businessInformationCalls:number;retries:number;};
export type GoogleBusinessRediscoveryResult={ok:boolean;status:GoogleBusinessConnectionStatus;rateLimited:boolean;retryAfter:string|null;userMessage:string;locationTitle:string|null;locationCount:number;};

const credentials=()=>({clientId:process.env.GOOGLE_BUSINESS_CLIENT_ID?.trim(),clientSecret:process.env.GOOGLE_BUSINESS_CLIENT_SECRET?.trim()});
export const googleBusinessRedirectUri=()=>`${(process.env.NEXT_PUBLIC_APP_URL||process.env.NEXT_PUBLIC_SITE_URL||"https://servonas.com").replace(/\/$/,"")}/api/google-business/callback`;
const discoveryCacheTtlMs=30*60_000;
const discoveryAttemptLeaseMs=60_000;
const discoveryCache=new Map<string,GoogleBusinessDiscoveryCacheEntry>();
const discoveryInflight=new Map<string,Promise<GoogleBusinessDiscoveryResult>>();

function log(event:string,details:Record<string,unknown>={}){console.info(event,{provider:"google_business_profile",...details});}
function clean(value:string|null|undefined,max=200){const next=value?.trim();return next?next.slice(0,max):"";}
const retryInfoSeconds=(details:{[key:string]:unknown}[]|undefined)=>details?.map(detail=>typeof detail.retryDelay==="string"?Number.parseFloat(detail.retryDelay):null).find((seconds):seconds is number=>seconds!==null&&Number.isFinite(seconds)&&seconds>=0)??null;
const rateLimitType=(diagnostics:Record<string,unknown>)=>{
 const metric=String(diagnostics.quotaMetric??"").toLowerCase();
 if(metric.includes("daily"))return "daily_quota";
 if(metric.includes("minute"))return "per_minute_quota";
 if(metric.includes("user"))return "per_user_quota";
 if(metric.includes("project"))return "project_quota";
 return diagnostics.googleStatus==="RESOURCE_EXHAUSTED"?"unknown_resource_exhausted":"temporary_request_limit";
};
const discoveryBackoffBaseMs=5*60_000;
const discoveryBackoffMaximumMs=6*60*60_000;
const discoveryBackoffJitterMs=30_000;
export const nextGoogleBusinessDiscoveryRetry=(attempt:number,retryAfter:string|null,retryInfo:number|null)=>retryAfter?{at:retryAfter,source:"retry_after_header"}:{at:retryInfo!=null?new Date(Date.now()+retryInfo*1000).toISOString():new Date(Date.now()+Math.min(discoveryBackoffMaximumMs,(discoveryBackoffBaseMs*2**Math.max(0,attempt-1))+Math.floor(Math.random()*discoveryBackoffJitterMs))).toISOString(),source:retryInfo!=null?"google_retry_info":"exponential_backoff"};
function parseRetryAfter(header:string|null){const value=clean(header,120);if(!value)return null;const seconds=Number(value);if(Number.isFinite(seconds)&&seconds>=0)return new Date(Date.now()+seconds*1000).toISOString();const date=Date.parse(value);return Number.isNaN(date)?null:new Date(date).toISOString();}
function quotaDiagnostics(details:{[key:string]:unknown}[]|undefined){
 const entries=Array.isArray(details)?details:[];
 const errorInfo=entries.find(detail=>String(detail["@type"]??"").includes("ErrorInfo"));
 const quotaFailure=entries.find(detail=>String(detail["@type"]??"").includes("QuotaFailure"));
 const metadata=errorInfo&&typeof errorInfo.metadata==="object"&&errorInfo.metadata?errorInfo.metadata as Record<string,unknown>:{};
 const violations=Array.isArray(quotaFailure?.violations)?quotaFailure.violations.slice(0,5).map(value=>{
  const violation=value&&typeof value==="object"?value as Record<string,unknown>:{};
  return{subject:clean(typeof violation.subject==="string"?violation.subject:null,200)||null,description:clean(typeof violation.description==="string"?violation.description:null,300)||null};
 }):[];
 return{googleReason:typeof errorInfo?.reason==="string"?clean(errorInfo.reason,120)||null:null,googleDomain:typeof errorInfo?.domain==="string"?clean(errorInfo.domain,120)||null:null,quotaMetric:metadata.quota_metric??metadata.quotaMetric??null,quotaLimitName:metadata.quota_limit??metadata.quotaLimit??null,quotaLocation:metadata.quota_location??metadata.quotaLocation??null,quotaDimensions:metadata.quota_dimensions??metadata.quotaDimensions??null,quotaViolations:violations};
}
function discoveryKey(input:{businessId:string}){return input.businessId;}
const persistenceResourceName="business_google_profile_connections" as const;
const persistenceEndpointPath="/rest/v1/business_google_profile_connections" as const;
const persistenceMethod="POST" as const;
const persistenceOperation="upsert" as const;
const persistenceConflictKey="business_id" as const;
const persistenceType="supabase" as const;
const databaseErrorCode=(error:unknown)=>{
 const value=error as {code?:unknown;message?:unknown;details?:unknown;hint?:unknown;name?:unknown;status?:unknown}|null;
 if(typeof value?.code==="string"&&value.code.trim())return value.code;
 const message=[value?.message,value?.details,value?.hint,value?.name].filter((part):part is string=>typeof part==="string"&&part.length>0).join(" ");
 return message.match(/\b(42P01|23502|23503|23505|42703|PGRST\d+)\b/i)?.[1]??null;
};
const safePersistenceMessage=(error:unknown)=>{
 const code=databaseErrorCode(error);
 if(code==="42P01"||code==="PGRST205")return "Google Business credential storage is not installed in this database yet.";
 if(code==="42703"||code==="PGRST204")return "Google Business credential storage is missing a required schema update.";
 if(code==="23502")return "Google Business credential storage is missing the nullable account-discovery schema update.";
 return error instanceof Error&&error.message?error.message:"Google Business credential persistence failed.";
};
const persistenceStatus=(error:unknown)=>{
 const value=error as {status?:unknown;code?:unknown}|null;
 if(typeof value?.status==="number")return value.status;
 if(typeof value?.status==="string"&&/^\d{3}$/.test(value.status))return Number(value.status);
 if(typeof value?.code==="string"){
  const match=value.code.match(/\b(\d{3})\b/);
  if(match)return Number(match[1]);
 }
 return null;
};

async function tokenRequest(params:URLSearchParams){
 const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:params,cache:"no-store"});
 const result=await response.json() as TokenResponse;if(!response.ok||!result.access_token)throw new GoogleBusinessTokenExchangeError(result.error_description||result.error||"Google authorization failed.",response.status,result.error||null);return result;
}
export async function exchangeGoogleBusinessCode(code:string){const {clientId,clientSecret}=credentials();if(!clientId||!clientSecret)throw new Error("Google Business OAuth is not configured.");return tokenRequest(new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:googleBusinessRedirectUri(),grant_type:"authorization_code"}));}
async function refreshAccessToken(refreshToken:string,context?:GoogleBusinessRequestContext){
 const {clientId,clientSecret}=credentials();if(!clientId||!clientSecret)throw new Error("Google Business OAuth is not configured.");
 if(context)log("google_business_token_refresh_started",{googleBusinessOperationId:context.googleBusinessOperationId,businessId:context.businessId,businessSlug:context.businessSlug??null,stage:context.stage,service:"oauth2.googleapis.com",endpoint:"/token",method:"POST"});
 try{
  const result=await tokenRequest(new URLSearchParams({refresh_token:refreshToken,client_id:clientId,client_secret:clientSecret,grant_type:"refresh_token"}));
  if(context)log("google_business_token_refresh_completed",{googleBusinessOperationId:context.googleBusinessOperationId,businessId:context.businessId,businessSlug:context.businessSlug??null,stage:context.stage,service:"oauth2.googleapis.com",endpoint:"/token",httpStatus:200});
  return result.access_token!;
 }catch(error){
  if(context)log("google_business_token_refresh_failed",{googleBusinessOperationId:context.googleBusinessOperationId,businessId:context.businessId,businessSlug:context.businessSlug??null,stage:context.stage,service:"oauth2.googleapis.com",endpoint:"/token",httpStatus:error instanceof GoogleBusinessTokenExchangeError?error.httpStatus:null,googleErrorCode:error instanceof GoogleBusinessTokenExchangeError?error.googleErrorCode:null});
  throw error;
 }
}

async function googleRequestOnce<T>(input:{url:string;accessToken:string;method?:string;service:string;endpoint:string;body?:string;context:GoogleBusinessRequestContext}){
 const requestCounter=input.context.requestCounter;
 const sequenceNumber=requestCounter?(requestCounter.current=(requestCounter.current??0)+1):1;
 const startedAt=Date.now();
 log("google_business_api_request_started",{googleBusinessOperationId:input.context.googleBusinessOperationId,stage:input.context.stage,service:input.service,endpoint:input.endpoint,method:input.method??"GET",businessId:input.context.businessId,businessSlug:input.context.businessSlug??null,accountId:input.context.accountId??null,locationId:input.context.locationId??null,requestSequenceNumber:sequenceNumber,retryAttempt:input.context.retryAttempt??0});
 const response=await fetch(input.url,{method:input.method??"GET",headers:{Authorization:`Bearer ${input.accessToken}`,...(input.body?{"Content-Type":"application/json"}:{})},body:input.body,cache:"no-store"});
 const durationMs=Date.now()-startedAt;
 const payload=await response.json().catch(()=>null) as (T&GoogleApiErrorPayload)|null;
 if(response.status===429){
  const retryAfter=parseRetryAfter(response.headers.get("retry-after"));
  const details=payload?.error?.details;
  const retryInfo=retryInfoSeconds(details),diagnostics={googleStatus:payload?.error?.status??null,googleErrorCode:payload?.error?.code??null,googleMessage:clean(payload?.error?.message,500)||null,...quotaDiagnostics(details),retryInfoSeconds:retryInfo,googleRequestId:response.headers.get("x-request-id")??response.headers.get("x-guploader-uploadid")??null};
  log("google_business_api_rate_limited",{googleBusinessOperationId:input.context.googleBusinessOperationId,stage:input.context.stage,service:input.service,endpoint:input.endpoint,httpStatus:429,retryAfter,retryAttempt:input.context.retryAttempt??0,businessId:input.context.businessId,businessSlug:input.context.businessSlug??null,accountId:input.context.accountId??null,locationId:input.context.locationId??null,requestSequenceNumber:sequenceNumber,durationMs,...diagnostics,rateLimitType:rateLimitType(diagnostics)});
  throw new GoogleBusinessApiError(payload?.error?.message||"Google Business Profile rate limited the request.",429,input.service,input.endpoint,retryAfter,payload?.error?.status??null,payload?.error?.code??null,diagnostics);
 }
 if(!response.ok){
  const retryAfter=parseRetryAfter(response.headers.get("retry-after")),details=payload?.error?.details,diagnostics={googleStatus:payload?.error?.status??null,googleErrorCode:payload?.error?.code??null,googleMessage:clean(payload?.error?.message,500)||null,...quotaDiagnostics(details),retryInfoSeconds:retryInfoSeconds(details),googleRequestId:response.headers.get("x-request-id")??response.headers.get("x-guploader-uploadid")??null};
  log("google_business_api_request_failed",{googleBusinessOperationId:input.context.googleBusinessOperationId,stage:input.context.stage,service:input.service,endpoint:input.endpoint,httpStatus:response.status,retryAfter,retryAttempt:input.context.retryAttempt??0,businessId:input.context.businessId,businessSlug:input.context.businessSlug??null,accountId:input.context.accountId??null,locationId:input.context.locationId??null,requestSequenceNumber:sequenceNumber,durationMs,...diagnostics});
  throw new GoogleBusinessApiError(payload?.error?.message||`Google Business Profile HTTP ${response.status}`,response.status,input.service,input.endpoint,retryAfter,payload?.error?.status??null,payload?.error?.code??null,diagnostics);
 }
 log("google_business_api_request_completed",{googleBusinessOperationId:input.context.googleBusinessOperationId,stage:input.context.stage,service:input.service,endpoint:input.endpoint,method:input.method??"GET",businessId:input.context.businessId,businessSlug:input.context.businessSlug??null,accountId:input.context.accountId??null,locationId:input.context.locationId??null,requestSequenceNumber:sequenceNumber,retryAttempt:input.context.retryAttempt??0,responseStatus:response.status,durationMs});
 return payload as T;
}

const retryableGoogleError=(error:unknown):error is GoogleBusinessApiError=>error instanceof GoogleBusinessApiError&&(error.httpStatus===429||error.httpStatus>=500);
const retryDelayMs=(error:GoogleBusinessApiError,attempt:number)=>Math.min(5000,error.retryAfter?Math.max(0,Date.parse(error.retryAfter)-Date.now()):250*2**attempt);
async function googleRequest<T>(input:{url:string;accessToken:string;method?:string;service:string;endpoint:string;body?:string;context:GoogleBusinessRequestContext}){
 for(let attempt=0;attempt<3;attempt++){
  try{return await googleRequestOnce<T>({...input,context:{...input.context,retryAttempt:attempt}});}
  catch(error){
   if(!retryableGoogleError(error)||attempt===2)throw error;
   const delay=retryDelayMs(error,attempt);
   log("google_business_api_retry_scheduled",{googleBusinessOperationId:input.context.googleBusinessOperationId,stage:input.context.stage,businessId:input.context.businessId,service:input.service,endpoint:input.endpoint,retryAttempt:attempt+1,delayMs:delay,httpStatus:error.httpStatus});
   await new Promise(resolve=>setTimeout(resolve,delay));
  }
 }
 throw new Error("Google Business Profile request failed after bounded retries.");
}

export async function persistGoogleBusinessConnection(input:GoogleBusinessDiscoveryPersistInput){
 const db=getSupabaseAdmin();if(!db)throw new Error("Google connection storage is unavailable.");
 const now=new Date().toISOString();
 const record:Record<string,unknown>={business_id:input.businessId,connected_by:input.connectedBy,refresh_token:input.refreshToken,status:input.status,connected_at:now,updated_at:now,last_discovery_attempt_at:input.lastDiscoveryAttemptAt??null,last_discovery_success_at:input.lastDiscoverySuccessAt??null,retry_after_at:input.retryAfterAt??null,last_discovery_error_code:input.lastDiscoveryErrorCode??null,last_discovery_error_message:input.lastDiscoveryErrorMessage??null,discovery_retry_attempt_count:input.discoveryRetryAttemptCount??0,discovery_operation_id:input.discoveryOperationId??null,discovery_retry_source:input.discoveryRetrySource??null,discovery_rate_limit_type:input.discoveryRateLimitType??null,discovery_diagnostics:input.discoveryDiagnostics??{}};
 if(input.googleAccountId!==undefined)record.google_account_id=input.googleAccountId;
 if(input.googleLocationId!==undefined)record.google_location_id=input.googleLocationId;
 if(input.locationTitle!==undefined)record.location_title=input.locationTitle;
 const {error}=await db.from("business_google_profile_connections").upsert(record,{onConflict:"business_id"});
 if(error)throw new GoogleBusinessPersistenceError(safePersistenceMessage(error),{persistenceType,tableName:persistenceResourceName,endpointPath:persistenceEndpointPath,method:persistenceMethod,operation:persistenceOperation,conflictKey:persistenceConflictKey,httpStatus:persistenceStatus(error),databaseErrorCode:databaseErrorCode(error),safeErrorMessage:safePersistenceMessage(error)});
}

export async function refreshGoogleBusinessAccessToken(refreshToken:string){
 return refreshAccessToken(refreshToken);
}

async function listGoogleBusinessLocationsUncached(accessToken:string,context:GoogleBusinessDiscoveryContext){
 const requestCounter={current:0};
 let duplicateAccountRequests=0;
 let accountManagementCalls=0;
 let businessInformationCalls=0;
 const retries=0;
 const knownAccountId=clean(context.knownAccountId,200).replace(/^accounts\//,"");
 let accounts:GoogleBusinessAccountsResponse;
 if(knownAccountId&&!context.force){
  accounts={accounts:[{name:`accounts/${knownAccountId}`}]};
  log("google_business_account_discovery_skipped_known_account",{googleBusinessOperationId:context.googleBusinessOperationId,businessId:context.businessId,businessSlug:context.businessSlug??null,stage:context.stage,accountId:knownAccountId});
 }else{
  accountManagementCalls+=1;
  log("google_business.account_discovery.start",{googleBusinessOperationId:context.googleBusinessOperationId,businessId:context.businessId,businessSlug:context.businessSlug??null,stage:context.stage,service:"mybusinessaccountmanagement.googleapis.com",endpoint:"/v1/accounts",attempt:0});
  accounts=await googleRequest<GoogleBusinessAccountsResponse>({url:"https://mybusinessaccountmanagement.googleapis.com/v1/accounts",accessToken,service:"mybusinessaccountmanagement.googleapis.com",endpoint:"/v1/accounts",context:{googleBusinessOperationId:context.googleBusinessOperationId,stage:context.stage,businessId:context.businessId,businessSlug:context.businessSlug,retryAttempt:0,requestCounter}});
  log("google_business.account_discovery.success",{googleBusinessOperationId:context.googleBusinessOperationId,businessId:context.businessId,businessSlug:context.businessSlug??null,stage:context.stage,service:"mybusinessaccountmanagement.googleapis.com",endpoint:"/v1/accounts",accountCount:accounts.accounts?.length??0});
 }
 for(const account of accounts.accounts??[]){if(account.name==="/accounts")duplicateAccountRequests+=1;}
 const locations:GoogleBusinessLocationMatch[]=[];
 for(const account of accounts.accounts??[]){
  if(!account.name)continue;
  const accountId=account.name.split("/").pop()||null;
  businessInformationCalls+=1;
  log("google_business.location_discovery.start",{googleBusinessOperationId:context.googleBusinessOperationId,businessId:context.businessId,businessSlug:context.businessSlug??null,stage:context.stage,service:"mybusinessbusinessinformation.googleapis.com",endpoint:`/v1/${account.name}/locations`,accountId});
  const result=await googleRequest<GoogleBusinessLocationsResponse>({url:`https://mybusinessbusinessinformation.googleapis.com/v1/${account.name}/locations?readMask=name,title&pageSize=100`,accessToken,service:"mybusinessbusinessinformation.googleapis.com",endpoint:`/v1/${account.name}/locations`,context:{googleBusinessOperationId:context.googleBusinessOperationId,stage:context.stage,businessId:context.businessId,businessSlug:context.businessSlug,accountId,retryAttempt:0,requestCounter}});
  log("google_business.location_discovery.success",{googleBusinessOperationId:context.googleBusinessOperationId,businessId:context.businessId,businessSlug:context.businessSlug??null,stage:context.stage,service:"mybusinessbusinessinformation.googleapis.com",endpoint:`/v1/${account.name}/locations`,accountId,locationCount:result.locations?.length??0});
  for(const location of result.locations??[]){const locationId=location.name?.split("/").pop();if(locationId&&accountId)locations.push({accountId,locationId,title:location.title||"Google Business Profile"});}
 }
 return {locations,duplicateAccountRequests,accountManagementCalls,businessInformationCalls,retries};
}

export async function discoverGoogleBusinessLocations(accessToken:string,input:GoogleBusinessDiscoveryContext):Promise<GoogleBusinessDiscoveryResult>{
 const key=discoveryKey(input);
 const cached=discoveryCache.get(key);
 if(!input.force&&cached&&cached.expiresAt>Date.now()){
  log("google_business_discovery_deferred",{googleBusinessOperationId:input.googleBusinessOperationId,businessId:input.businessId,stage:input.stage,reason:"cached_discovery_valid",cacheTtlMs:Math.max(0,cached.expiresAt-Date.now())});
  return cached.result;
 }
 const running=discoveryInflight.get(key);
 if(!input.force&&running){
  log("google_business_discovery_deferred",{googleBusinessOperationId:input.googleBusinessOperationId,businessId:input.businessId,stage:input.stage,reason:"inflight_reused"});
  return running;
 }
 const work=(async()=>{
  try{
   const listed=await listGoogleBusinessLocationsUncached(accessToken,input);
   const wanted=input.businessName.trim().toLowerCase();
   const matches=listed.locations.filter((location)=>location.title.trim().toLowerCase()===wanted);
   const location=matches.length===1?matches[0]:listed.locations.length===1?listed.locations[0]:null;
   const result:GoogleBusinessDiscoveryResult={status:location?"connected":"account_discovery_pending",location,locations:listed.locations,rateLimited:false,retryAfter:null,retryInfoSeconds:null,diagnostics:{},userMessage:location?`Google Business Profile connected: ${location.title}`:listed.locations.length?"Google Business is connected, but Servonas needs a later discovery step to choose the right profile.":"Google Business is connected, but no Google Business Profile was found yet.",duplicateAccountRequests:listed.duplicateAccountRequests,accountManagementCalls:listed.accountManagementCalls,businessInformationCalls:listed.businessInformationCalls,retries:listed.retries};
   discoveryCache.set(key,{expiresAt:Date.now()+discoveryCacheTtlMs,result});
   return result;
  }catch(error){
   if(error instanceof GoogleBusinessApiError&&error.httpStatus===429){
    const result:GoogleBusinessDiscoveryResult={status:"account_discovery_rate_limited",location:null,locations:[],rateLimited:true,retryAfter:error.retryAfter,retryInfoSeconds:Number(error.diagnostics.retryInfoSeconds??null)||null,diagnostics:error.diagnostics,userMessage:"Google is temporarily limiting Business Profile requests. Your OAuth connection is still intact, so you do not need to reconnect.",duplicateAccountRequests:0,accountManagementCalls:error.service==="mybusinessaccountmanagement.googleapis.com"?1:0,businessInformationCalls:error.service==="mybusinessbusinessinformation.googleapis.com"?1:0,retries:0};
    discoveryCache.set(key,{expiresAt:Date.now()+Math.min(discoveryCacheTtlMs,60_000),result});
    log(error.service==="mybusinessaccountmanagement.googleapis.com"?"google_business.account_discovery.rate_limited":"google_business.location_discovery.rate_limited",{googleBusinessOperationId:input.googleBusinessOperationId,businessId:input.businessId,businessSlug:input.businessSlug??null,stage:input.stage,service:error.service,endpoint:error.endpoint,httpStatus:error.httpStatus,googleErrorCode:error.googleCode,errorStatus:error.googleStatus,retryAfter:error.retryAfter,attempt:0,...error.diagnostics});
    log("google_business_retry_scheduled",{googleBusinessOperationId:input.googleBusinessOperationId,businessId:input.businessId,businessSlug:input.businessSlug??null,stage:input.stage,service:error.service,endpoint:error.endpoint,httpStatus:error.httpStatus,retryAfter:error.retryAfter,retryAttempt:0});
    return result;
   }
   throw error;
  }finally{
   discoveryInflight.delete(key);
  }
 })();
 discoveryInflight.set(key,work);
 return work;
}

export async function retryGoogleBusinessLocationDiscovery(input:{businessId:string;businessSlug:string;businessName:string;actorUserId:string;connectedBy:string;googleBusinessOperationId:string;force?:boolean;}):Promise<GoogleBusinessRediscoveryResult>{
 const db=getSupabaseAdmin();if(!db)throw new Error("Google connection storage is unavailable.");
 const {data:connection,error}=await db.from("business_google_profile_connections").select("refresh_token,status,google_account_id,google_location_id,location_title,retry_after_at,last_discovery_attempt_at,discovery_retry_attempt_count,discovery_retry_source").eq("business_id",input.businessId).maybeSingle();
 if(error)throw new GoogleBusinessPersistenceError(safePersistenceMessage(error),{persistenceType,tableName:persistenceResourceName,endpointPath:persistenceEndpointPath,method:"GET",operation:"select",conflictKey:persistenceConflictKey,httpStatus:persistenceStatus(error),databaseErrorCode:databaseErrorCode(error),safeErrorMessage:safePersistenceMessage(error)});
 if(!connection?.refresh_token)throw new Error("Reconnect Google Business Profile before retrying account discovery.");
 if(!input.force&&connection.google_account_id&&connection.google_location_id){
  const now=new Date().toISOString(),title=connection.location_title||input.businessName;
  await persistGoogleBusinessConnection({businessId:input.businessId,connectedBy:input.connectedBy,refreshToken:connection.refresh_token,status:"connected",googleAccountId:connection.google_account_id,googleLocationId:connection.google_location_id,locationTitle:title,lastDiscoverySuccessAt:now,retryAfterAt:null,lastDiscoveryErrorCode:null,lastDiscoveryErrorMessage:null,discoveryRetryAttemptCount:0,discoveryOperationId:input.googleBusinessOperationId});
  log("google_business_account_discovery_skipped_known_location",{businessId:input.businessId,businessSlug:input.businessSlug,stage:"account_discovery_retry",accountId:connection.google_account_id,locationId:connection.google_location_id,operationId:input.googleBusinessOperationId});
  log("google_business.connection_verified",{businessId:input.businessId,businessSlug:input.businessSlug,stage:"account_discovery_retry",accountId:connection.google_account_id,locationId:connection.google_location_id,operationId:input.googleBusinessOperationId,verificationSource:"persisted_account_location"});
  return{ok:true,status:"connected",rateLimited:false,retryAfter:null,userMessage:`Google Business Profile connected: ${title}`,locationTitle:title,locationCount:1};
 }
 const retryAfterAt=typeof connection.retry_after_at==="string"?connection.retry_after_at:null;
 if(!input.force&&retryAfterAt&&new Date(retryAfterAt).getTime()>Date.now()){log("google_business_account_discovery_skipped_due_to_backoff",{businessId:input.businessId,businessSlug:input.businessSlug,stage:"account_discovery_retry",attempt:connection.discovery_retry_attempt_count??0,lastAttemptAt:connection.last_discovery_attempt_at??null,nextRetryAt:retryAfterAt,httpStatus:429,retryAfter:retryAfterAt,retrySource:connection.discovery_retry_source??"fallback",operationId:input.googleBusinessOperationId});return{ok:false,status:connection.status??"account_discovery_rate_limited",rateLimited:true,retryAfter:retryAfterAt,userMessage:"Google is temporarily limiting Business Profile requests. Your OAuth connection is still intact, so you do not need to reconnect.",locationTitle:null,locationCount:0};}
 if(!input.force){
  const attemptStartedAt=new Date().toISOString(),leaseCutoff=new Date(Date.now()-discoveryAttemptLeaseMs).toISOString();
  const {data:claim,error:claimError}=await db.from("business_google_profile_connections").update({last_discovery_attempt_at:attemptStartedAt,discovery_operation_id:input.googleBusinessOperationId,updated_at:attemptStartedAt}).eq("business_id",input.businessId).or(`last_discovery_attempt_at.is.null,last_discovery_attempt_at.lt.${leaseCutoff}`).select("business_id").maybeSingle();
  if(claimError)throw new GoogleBusinessPersistenceError(safePersistenceMessage(claimError),{persistenceType,tableName:persistenceResourceName,endpointPath:persistenceEndpointPath,method:"POST",operation:"update",conflictKey:persistenceConflictKey,httpStatus:persistenceStatus(claimError),databaseErrorCode:databaseErrorCode(claimError),safeErrorMessage:safePersistenceMessage(claimError)});
  if(!claim){log("google_business_account_discovery_skipped_due_to_backoff",{businessId:input.businessId,businessSlug:input.businessSlug,stage:"account_discovery_retry",attempt:connection.discovery_retry_attempt_count??0,lastAttemptAt:connection.last_discovery_attempt_at??null,nextRetryAt:retryAfterAt,httpStatus:null,retryAfter:retryAfterAt,retrySource:"discovery_attempt_lease",operationId:input.googleBusinessOperationId});return{ok:false,status:connection.status??"account_discovery_pending",rateLimited:false,retryAfter:retryAfterAt,userMessage:"Google Business discovery is already in progress. Servonas will retry later.",locationTitle:connection.location_title??null,locationCount:0};}
 }
 const refreshContext={googleBusinessOperationId:input.googleBusinessOperationId,businessId:input.businessId,businessSlug:input.businessSlug,stage:"oauth_token_refresh"};
 const accessToken=await refreshAccessToken(connection.refresh_token,refreshContext);
 const discovery=await discoverGoogleBusinessLocations(accessToken,{googleBusinessOperationId:input.googleBusinessOperationId,businessId:input.businessId,businessSlug:input.businessSlug,actorUserId:input.actorUserId,stage:"account_discovery_retry",businessName:input.businessName,knownAccountId:input.force?null:connection.google_account_id,force:input.force});
 const now=new Date().toISOString();
 if(discovery.rateLimited){
  const attempt=Number(connection.discovery_retry_attempt_count??0)+1,retry=nextGoogleBusinessDiscoveryRetry(attempt,discovery.retryAfter,discovery.retryInfoSeconds),nextRetryAt=retry.at,limitType=rateLimitType(discovery.diagnostics);
  await persistGoogleBusinessConnection({businessId:input.businessId,connectedBy:input.connectedBy,refreshToken:connection.refresh_token,status:"account_discovery_rate_limited",googleAccountId:connection.google_account_id,googleLocationId:connection.google_location_id,locationTitle:connection.location_title,lastDiscoveryAttemptAt:now,retryAfterAt:nextRetryAt,lastDiscoveryErrorCode:"rate_limited",lastDiscoveryErrorMessage:"Google is temporarily limiting Business Profile requests. Your OAuth connection is still intact, so you do not need to reconnect.",discoveryRetryAttemptCount:attempt,discoveryOperationId:input.googleBusinessOperationId,discoveryRetrySource:retry.source,discoveryRateLimitType:limitType,discoveryDiagnostics:discovery.diagnostics});
  log("google_business_account_discovery_rate_limited",{businessId:input.businessId,businessSlug:input.businessSlug,stage:"account_discovery_retry",attempt,lastAttemptAt:now,nextRetryAt,httpStatus:429,retryAfter:discovery.retryAfter,retrySource:retry.source,rateLimitType:limitType,operationId:input.googleBusinessOperationId,...discovery.diagnostics});
  return{ok:false,status:"account_discovery_rate_limited",rateLimited:true,retryAfter:nextRetryAt,userMessage:"Google is temporarily limiting Business Profile requests. Your OAuth connection is still intact, so you do not need to reconnect.",locationTitle:null,locationCount:discovery.locations.length};
 }
 if(!discovery.location){
  await persistGoogleBusinessConnection({businessId:input.businessId,connectedBy:input.connectedBy,refreshToken:connection.refresh_token,status:"account_discovery_pending",googleAccountId:connection.google_account_id,googleLocationId:connection.google_location_id,locationTitle:connection.location_title,lastDiscoveryAttemptAt:now,retryAfterAt:null,lastDiscoveryErrorCode:"location_selection_pending",lastDiscoveryErrorMessage:discovery.userMessage});
  return{ok:false,status:"account_discovery_pending",rateLimited:false,retryAfter:null,userMessage:discovery.userMessage,locationTitle:null,locationCount:discovery.locations.length};
 }
 await persistGoogleBusinessConnection({businessId:input.businessId,connectedBy:input.connectedBy,refreshToken:connection.refresh_token,status:"connected",googleAccountId:discovery.location.accountId,googleLocationId:discovery.location.locationId,locationTitle:discovery.location.title,lastDiscoveryAttemptAt:now,lastDiscoverySuccessAt:now,retryAfterAt:null,lastDiscoveryErrorCode:null,lastDiscoveryErrorMessage:null,discoveryRetryAttemptCount:0,discoveryOperationId:input.googleBusinessOperationId});
 log("google_business.connection_verified",{businessId:input.businessId,businessSlug:input.businessSlug,stage:"account_discovery_retry",accountId:discovery.location.accountId,locationId:discovery.location.locationId,operationId:input.googleBusinessOperationId,verificationSource:"google_discovery"});
 return{ok:true,status:"connected",rateLimited:false,retryAfter:null,userMessage:`Google Business Profile connected: ${discovery.location.title}`,locationTitle:discovery.location.title,locationCount:discovery.locations.length};
}

const stars:Record<string,number>={ONE:1,TWO:2,THREE:3,FOUR:4,FIVE:5};
export async function getGoogleBusinessProfileReviews(businessId:string):Promise<GoogleProfileReviews|null>{
 const db=getSupabaseAdmin();if(!db)return null;const {data:connection}=await db.from("business_google_profile_connections").select("refresh_token,google_account_id,google_location_id,status").eq("business_id",businessId).maybeSingle();if(!connection||connection.status!=="connected"||!connection.google_account_id||!connection.google_location_id)return null;
 try{const accessToken=await refreshAccessToken(connection.refresh_token),result=await googleRequest<{averageRating?:number;totalReviewCount?:number;reviews?:{reviewId?:string;reviewer?:{displayName?:string;profilePhotoUrl?:string};starRating?:string;comment?:string;createTime?:string;reviewReply?:{comment?:string;updateTime?:string}}[]}>({url:`https://mybusiness.googleapis.com/v4/accounts/${encodeURIComponent(connection.google_account_id)}/locations/${encodeURIComponent(connection.google_location_id)}/reviews?pageSize=50&orderBy=updateTime%20desc`,accessToken,service:"mybusiness.googleapis.com",endpoint:`/v4/accounts/${encodeURIComponent(connection.google_account_id)}/locations/${encodeURIComponent(connection.google_location_id)}/reviews`,context:{googleBusinessOperationId:`gbr-${businessId}`,stage:"review_sync",businessId,accountId:connection.google_account_id,locationId:connection.google_location_id,retryAttempt:0,requestCounter:{current:0}}});return {rating:Number(result.averageRating||0),reviewCount:Number(result.totalReviewCount||0),reviews:(result.reviews??[]).map(review=>({reviewId:review.reviewId||"",author:review.reviewer?.displayName||"Google user",authorUri:null,rating:stars[review.starRating||""]||0,text:review.comment||"",publishedAt:review.createTime||null,reply:review.reviewReply?.comment||null,replyUpdatedAt:review.reviewReply?.updateTime||null})).filter(review=>review.rating>0&&review.text&&review.reviewId)};}catch(error){console.error("Google Business Profile review sync failed",{businessId,message:error instanceof Error?error.message:"unknown"});return null;}
}

const reviewName=(value:string)=>value.toLocaleLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
export class GoogleReviewSyncConflictError extends Error{}
export class GoogleReviewSyncCooldownError extends Error{}
const manualReviewSyncCooldownMs=5*60*1000;

/** Syncs the authoritative Google review feed. Suggestions are intentionally
 * non-suppressing: a staff member must confirm them in the dashboard. */
export async function syncGoogleBusinessReviews(businessId:string){
 const db=getSupabaseAdmin();if(!db)throw new Error("Supabase is unavailable.");
 const {data:connection}=await db.from("business_google_profile_connections").select("refresh_token,google_account_id,google_location_id,status").eq("business_id",businessId).maybeSingle();
 if(!connection?.refresh_token||connection.status!=="connected"||!connection.google_account_id||!connection.google_location_id)throw new Error("Google Business Profile is not connected or needs reauthorization.");
 const {data:location,error:locationError}=await db.from("business_google_locations").upsert({business_id:businessId,google_account_id:connection.google_account_id,google_location_id:connection.google_location_id,is_active:true},{onConflict:"business_id,google_location_id"}).select("id").single();
 if(locationError||!location)throw new Error("Google review location storage is unavailable.");
 const {data:latestSuccess}=await db.from("google_review_sync_runs").select("completed_at").eq("business_id",businessId).eq("status","succeeded").order("completed_at",{ascending:false}).limit(1).maybeSingle();
 if(latestSuccess?.completed_at&&Date.now()-new Date(latestSuccess.completed_at).getTime()<manualReviewSyncCooldownMs)throw new GoogleReviewSyncCooldownError("Reviews were synced recently. Please wait a few minutes before trying again.");
 const {data:run,error:runError}=await db.from("google_review_sync_runs").insert({business_id:businessId,google_location_id:location.id,status:"started"}).select("id").single();
 if(runError){if(runError.code==="23505")throw new GoogleReviewSyncConflictError("A review sync is already in progress.");throw new Error("Google review sync could not be started.");}
 const startedAt=new Date().toISOString(); let seen=0;
 let inserted=0,updated=0;
 try{
  const {data:existingReviews,error:existingReviewsError}=await db.from("google_reviews").select("google_review_id").eq("business_id",businessId).eq("google_location_id",location.id);
  if(existingReviewsError)throw new Error("Google review storage is unavailable.");
  const existingIds=new Set((existingReviews??[]).map(review=>review.google_review_id));
  const accessToken=await refreshAccessToken(connection.refresh_token,{googleBusinessOperationId:`review-sync-${businessId}`,stage:"review_sync",businessId,accountId:connection.google_account_id,locationId:connection.google_location_id,requestCounter:{current:0}});
  let pageToken="";
  do {
   const query=new URLSearchParams({pageSize:"50",orderBy:"updateTime desc"});if(pageToken)query.set("pageToken",pageToken);
   const endpoint=`/v4/accounts/${encodeURIComponent(connection.google_account_id)}/locations/${encodeURIComponent(connection.google_location_id)}/reviews`;
   const page=await googleRequest<{reviews?:{reviewId?:string;reviewer?:{displayName?:string;profilePhotoUrl?:string};starRating?:string;comment?:string;createTime?:string;updateTime?:string;reviewReply?:{comment?:string;updateTime?:string};reviewUrl?:string}[];nextPageToken?:string}>({url:`https://mybusiness.googleapis.com${endpoint}?${query}`,accessToken,service:"mybusiness.googleapis.com",endpoint,context:{googleBusinessOperationId:`review-sync-${businessId}`,stage:"review_sync",businessId,accountId:connection.google_account_id,locationId:connection.google_location_id,requestCounter:{current:0}}});
   for(const review of page.reviews??[]){
    if(!review.reviewId)continue; seen++;if(existingIds.has(review.reviewId))updated++;else{inserted++;existingIds.add(review.reviewId);}
    const {data:stored,error}=await db.from("google_reviews").upsert({business_id:businessId,google_location_id:location.id,google_review_id:review.reviewId,reviewer_display_name:review.reviewer?.displayName??"Google user",reviewer_profile_photo_url:review.reviewer?.profilePhotoUrl??null,star_rating:stars[review.starRating??""]??null,review_text:review.comment??"",review_created_at:review.createTime??null,review_updated_at:review.updateTime??review.createTime??null,reply_text:review.reviewReply?.comment??null,reply_updated_at:review.reviewReply?.updateTime??null,google_review_url:review.reviewUrl??null,is_available:true,last_seen_at:new Date().toISOString(),updated_at:new Date().toISOString()},{onConflict:"google_location_id,google_review_id"}).select("id,reviewer_display_name,review_created_at").single();
    if(error||!stored)throw new Error("Google review storage failed.");
    const {data:customers}=await db.from("customers").select("id,first_name,last_name").eq("business_id",businessId).eq("is_deleted",false);
    const name=reviewName(stored.reviewer_display_name??"");
    for(const customer of customers??[]){const customerName=reviewName(`${customer.first_name??""} ${customer.last_name??""}`);if(name&&customerName===name)await db.from("google_review_customer_matches").upsert({business_id:businessId,review_id:stored.id,customer_id:customer.id,status:"suggested",confidence:.70,match_reason:{strategy:"exact_normalized_name",review_created_at:stored.review_created_at}},{onConflict:"review_id,customer_id",ignoreDuplicates:true});}
   }
   pageToken=page.nextPageToken??"";
  } while(pageToken);
  await db.from("google_reviews").update({is_available:false,updated_at:new Date().toISOString()}).eq("business_id",businessId).eq("google_location_id",location.id).lt("last_seen_at",startedAt);
  await db.from("google_review_sync_runs").update({status:"succeeded",completed_at:new Date().toISOString(),records_seen:seen,records_inserted:inserted,records_updated:updated}).eq("id",run.id);
  return {ok:true,recordsSeen:seen,recordsInserted:inserted,recordsUpdated:updated};
 }catch(error){
  const api=error instanceof GoogleBusinessApiError?error:null,kind=googleBusinessFailureKind(error),permission=kind==="authentication"||kind==="permission";
  await db.from("google_review_sync_runs").update({status:permission?"permissions_error":"failed",completed_at:new Date().toISOString(),records_seen:seen,records_inserted:inserted,records_updated:updated,error_code:api?.googleStatus??(error instanceof GoogleBusinessTokenExchangeError?error.googleErrorCode:kind),error_message:googleBusinessUserMessage(error).slice(0,1000)}).eq("id",run.id);
  throw error;
 }
}

export async function postGoogleBusinessProfileReviewReply(input:{businessId:string;reviewId:string;reply:string}){
 const db=getSupabaseAdmin();if(!db)throw new Error("Google Business Profile is unavailable.");
 const {data:connection}=await db.from("business_google_profile_connections").select("refresh_token,google_account_id,google_location_id,status").eq("business_id",input.businessId).maybeSingle();
 if(!connection||connection.status!=="connected"||!connection.google_account_id||!connection.google_location_id)throw new Error("Connect Google Business Profile before posting a reply.");
 const accessToken=await refreshAccessToken(connection.refresh_token),url=`https://mybusiness.googleapis.com/v4/accounts/${encodeURIComponent(connection.google_account_id)}/locations/${encodeURIComponent(connection.google_location_id)}/reviews/${encodeURIComponent(input.reviewId)}/reply`;
 await googleRequest<unknown>({url,method:"PUT",body:JSON.stringify({comment:input.reply}),accessToken,service:"mybusiness.googleapis.com",endpoint:`/v4/accounts/${encodeURIComponent(connection.google_account_id)}/locations/${encodeURIComponent(connection.google_location_id)}/reviews/${encodeURIComponent(input.reviewId)}/reply`,context:{googleBusinessOperationId:`gbr-${input.businessId}`,stage:"review_reply",businessId:input.businessId,accountId:connection.google_account_id,locationId:connection.google_location_id,retryAttempt:0,requestCounter:{current:0}}});
}

export async function generateGoogleBusinessReviewReply(input:{businessName:string;author:string;rating:number;review:string}){
 const apiKey=process.env.OPENAI_API_KEY?.trim();if(!apiKey)throw new Error("AI review replies are not configured.");
 const response=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json"},body:JSON.stringify({model:process.env.OPENAI_ASSISTANT_MODEL?.trim()||"gpt-4.1-mini",temperature:.35,messages:[{role:"system",content:"Write one concise, natural Google Business Profile review reply for a small business. Use only the review facts. Thank positive reviewers specifically without repeating their review. For a negative review, acknowledge the concern professionally, do not argue or admit liability, and invite an offline resolution. Never invent details. Return only the reply."},{role:"user",content:JSON.stringify(input)}]})});
 const payload=await response.json().catch(()=>null) as {choices?:{message?:{content?:string}}[];error?:{message?:string}}|null,reply=payload?.choices?.[0]?.message?.content?.trim();if(!response.ok||!reply)throw new Error(payload?.error?.message||"Servonas could not generate a reply.");return reply.slice(0,1500);
}
