import {randomUUID} from "node:crypto";

export async function jobReturnContext(supabase:any,businessId:string,jobId:string){
 const {data,error}=await supabase.rpc("rental_return_context",{p_business:businessId,p_job:jobId});
 if(error)throw new Error("Equipment verification could not be loaded.");
 return data as {fingerprint:string;manifest:{key:string;name:string;quantity:number}[];returned:boolean;hasException:boolean}|null;
}
export async function confirmJobReturn(supabase:any,businessId:string,jobId:string,fingerprint:string,requestId:string,resolutionNote?:string){
 if(!fingerprint||!requestId)throw new Error("Confirm the physical equipment return before completing this job.");
 const {error}=await supabase.rpc("record_rental_return",{
  p_business:businessId,p_job:jobId,p_request:requestId||randomUUID(),p_fingerprint:fingerprint,p_outcome:"returned",p_items:null,p_resolution_note:resolutionNote||null
 });
 if(error)throw new Error("Equipment return could not be confirmed. Check for missing or damaged items or contact the office.");
}
export async function recordJobReturnReport(supabase:any,businessId:string,jobId:string,form:FormData){
 const keys=form.getAll("equipmentKey").map(String);
 const items=keys.map(key=>({key,returned:Number(form.get(`returned:${key}`)),damaged:Number(form.get(`damaged:${key}`)),missing:Number(form.get(`missing:${key}`))}));
 const {error}=await supabase.rpc("record_rental_return",{p_business:businessId,p_job:jobId,
  p_request:String(form.get("requestId")??""),p_fingerprint:String(form.get("returnFingerprint")??""),p_outcome:"exception",p_items:items});
 if(error)throw new Error("The equipment report could not be saved. Check the quantities and try again.");
}
