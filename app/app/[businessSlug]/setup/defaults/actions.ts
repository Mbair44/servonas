"use server";
import {requireWorkspace} from "@/lib/workspace";
import {validDefaultsInput} from "@/lib/businessDefaults";
export type DefaultsInput={timezone:string;days:number[];opens:string;closes:string;deposit:number;confirmDeposit:boolean;fingerprint:string;version:number;skip:boolean};
export async function saveDefaults(slug:string,input:DefaultsInput){
 if(!input||typeof input.fingerprint!=="string"||!/^[a-f0-9]{32}$/.test(input.fingerprint)||
  (!input.skip&&!validDefaultsInput(input)))return {ok:false,message:"Review the settings and try again."};
 const {supabase,business,role}=await requireWorkspace(slug);
 if(role!=="owner"&&role!=="admin")return {ok:false,message:"Only owners and admins can review defaults."};
 const {error}=await supabase.rpc("review_business_defaults",{p_business:business.id,p_fingerprint:input.fingerprint,
  p_timezone:input.timezone,p_days:input.days,p_opens:input.opens,p_closes:input.closes,p_deposit:input.deposit,
  p_confirm_deposit:input.confirmDeposit,p_skip:input.skip,p_draft_version:input.version});
 if(error)return {ok:false,message:error.code==="40001"?"Settings changed elsewhere. Reload before reviewing again.":"Settings could not be saved. Check the values and try again."};
 return {ok:true,message:input.skip?"Review deferred.":"Settings saved."};
}

export async function saveDefaultsDraft(slug:string,version:number,input:Omit<DefaultsInput,"confirmDeposit"|"fingerprint"|"version"|"skip">){
 if(!Number.isSafeInteger(version)||version<1||!validDefaultsInput({...input,confirmDeposit:true}))return {ok:false,message:"Check the suggested settings."} as const;
 const {supabase,business,role}=await requireWorkspace(slug);
 if(role!=="owner"&&role!=="admin")return {ok:false,message:"Access denied."} as const;
 const {data,error}=await supabase.rpc("save_business_defaults_draft",{p_business:business.id,p_version:version,
  p_draft:{timezone:input.timezone,days:input.days,opens:input.opens,closes:input.closes,deposit:input.deposit}});
 if(error||!Number.isSafeInteger(data))return {ok:false,message:error?.code==="40001"?"Draft changed on another device. Reload to resume.":"Draft could not be saved."} as const;
 return {ok:true,version:data} as const;
}
