import type {SmsReceipt} from "./smsSendReceipts.ts";

export class TenantSmsError extends Error {
 code:string|null;messageSid:string|null;
 constructor(message:string,code:string|null=null,messageSid:string|null=null){super(message);this.name="TenantSmsError";this.code=code;this.messageSid=messageSid;}
}

/** A local denial before any receipt or provider submission exists. */
export class SmsPreflightError extends TenantSmsError {}

export type SmsPersistenceStage="receipt"|"usage"|"history"|"receipt_status"|"unknown";
export class SmsPersistenceError extends Error {
 stage:SmsPersistenceStage;
 constructor(stage:SmsPersistenceStage){super(smsPersistenceWarning(stage));this.stage=stage;}
}
export function smsPersistenceWarning(stage:SmsPersistenceStage){
 const detail={receipt:"the acceptance confirmation",usage:"the usage record",history:"the message history or attachments",receipt_status:"the accounting confirmation",unknown:"the internal records"}[stage];
 return `Twilio accepted this message, but ${detail} could not be saved. Do not resend. Contact your administrator for reconciliation.`;
}

type ProviderResult={sid?:string;message?:string;code?:number};
type SubmissionDependencies<T extends ProviderResult>={
 submit:()=>Promise<{status:number;ok:boolean;message:T}>;
 bind:(receipt:SmsReceipt,sid:string)=>Promise<void>;
 persist:(receipt:SmsReceipt,message:T)=>Promise<void>;
 mark:(receipt:SmsReceipt,state:"pending"|"rejected",stage:string)=>Promise<void>;
 report:(receipt:SmsReceipt,sid:string,stage:SmsPersistenceStage)=>void;
};

/** Only the winning reservation may call this function. A provider response with
 * a SID is irrevocably accepted even when every subsequent database write fails.
 */
export async function executeSmsSubmission<T extends ProviderResult>(
 reservation:{receipt:SmsReceipt;claimed:boolean},deps:SubmissionDependencies<T>
){
 const {receipt,claimed}=reservation;
 if(!claimed){
  if(receipt.message_sid){
   if(receipt.state!=="reconciled"){
    const stage=receipt.failure_stage;
    return {sid:receipt.message_sid,persistenceWarning:smsPersistenceWarning(stage==="usage"||stage==="history"||stage==="receipt_status"?stage:"unknown")};
   }
   return {sid:receipt.message_sid};
  }
  throw new TenantSmsError("This SMS request is pending or its outcome is uncertain. Check Twilio before sending another message.","SEND_UNCERTAIN");
 }
 const mark=async(state:"pending"|"rejected",stage:string)=>{try{await deps.mark(receipt,state,stage);}catch{/* Reservation remains blocked. */}};
 let response:Awaited<ReturnType<typeof deps.submit>>;
 try{response=await deps.submit();}catch{
  await mark("pending","provider_unknown");
  throw new TenantSmsError("The Twilio send outcome is uncertain. Check Twilio before sending another message.","SEND_UNCERTAIN");
 }
 const {message}=response;
 if(!response.ok||!message.sid){
  const rejected=response.status>=400&&response.status<500&&![408,429].includes(response.status);
  await mark(rejected?"rejected":"pending",rejected?"provider_rejected":"provider_unknown");
  throw new TenantSmsError(rejected?(message.message||"Twilio rejected the message.").slice(0,500):"The Twilio send outcome is uncertain. Check Twilio before sending another message.",rejected?String(message.code??response.status):"SEND_UNCERTAIN");
 }
 let stage:SmsPersistenceStage="receipt";
 try{
  await deps.bind(receipt,message.sid);
  stage="unknown";
  await deps.persist({...receipt,message_sid:message.sid},message);
 }catch(error){
  if(error instanceof SmsPersistenceError)stage=error.stage;
  deps.report(receipt,message.sid,stage);
  return {sid:message.sid,persistenceWarning:smsPersistenceWarning(stage)};
 }
 return {sid:message.sid};
}
