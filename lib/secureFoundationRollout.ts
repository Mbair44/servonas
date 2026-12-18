import {createClient} from "@supabase/supabase-js";

// Read on every affected server operation. Missing configuration, an unapplied
// migration or a database error must keep these operations suspended.
export async function isSecureFoundationPaused():Promise<boolean>{
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return true;
 try{
  const db=createClient(url,key,{auth:{persistSession:false},global:{
   fetch:(input,init)=>fetch(input,{...init,cache:"no-store"})
  }});
  const {data,error}=await db.from("secure_foundation_rollout_control")
   .select("paused").eq("id",true).maybeSingle();
  return Boolean(error)||data?.paused!==false;
 }catch{return true;}
}
