"use server";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {minimalRegistrationEnabled,validRegistrationName} from "@/lib/minimalRegistration";

type Result<T>={ok:true;data:T}|{ok:false;conflict:boolean;message:string};
const unavailable={ok:false,conflict:false,message:"Setup is temporarily unavailable. Please try again later."} as const;
async function authorized(){
 if(!minimalRegistrationEnabled())return null;
 const db=await createSupabaseServerClient();
 const {data:{user},error}=await db.auth.getUser();
 return !error&&user?.email_confirmed_at?db:null;
}
function failure(code?:string){
 return code==="40001"
  ?{ok:false,conflict:true,message:"This setup changed on another device. Copy your changes, then load the saved version."} as const
  :unavailable;
}
export async function saveMinimalRegistration(name:string,version:number):Promise<Result<{version:number}>>{
 if(typeof name!=="string"||name.length>120||/[\u0000-\u001f\u007f]/.test(name)||!Number.isSafeInteger(version)||version<0)return unavailable;
 try{
  const db=await authorized();if(!db)return unavailable;
  const {data,error}=await db.rpc("save_minimal_registration",{p_name:name,p_expected:version});
  if(error)return failure(error.code);
  if(!Number.isSafeInteger(data?.version)||data.version<1)return unavailable;
  return {ok:true,data:{version:data.version}};
 }catch{return unavailable;}
}
export async function completeMinimalRegistration(name:string,version:number):Promise<Result<{slug:string}>>{
 if(!validRegistrationName(name)||!Number.isSafeInteger(version)||version<0)return unavailable;
 try{
  const db=await authorized();if(!db)return unavailable;
  const {data:id,error}=await db.rpc("complete_minimal_registration",{p_name:name,p_expected:version});
  if(error||typeof id!=="string")return failure(error?.code);
  const {data:business,error:lookupError}=await db.from("businesses").select("slug").eq("id",id).single();
  if(lookupError||!business?.slug)return unavailable;
  return {ok:true,data:{slug:business.slug}};
 }catch{return unavailable;}
}
