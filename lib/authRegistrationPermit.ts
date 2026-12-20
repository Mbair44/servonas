import {createHash,randomBytes} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {getSupabaseAdmin} from "./supabaseAdmin";

// Call only after authorization or validation of an existing invitation token.
export async function issueAuthRegistrationPermit(admin:SupabaseClient,email:string){
 const proof=randomBytes(32).toString("hex");
 const tokenHash=createHash("sha256").update(proof).digest("hex");
 const {error}=await admin.from("auth_registration_permits").insert({
  token_hash:tokenHash,email:email.trim().toLowerCase(),expires_at:new Date(Date.now()+5*60_000).toISOString(),
 });
 if(error)throw new Error("Could not prepare the authorized invitation.");
 return proof;
}

export async function validInvitedSignup(next:string|null|undefined,email:string,adminOverride?:SupabaseClient|null){
 if(!next||!email)return false;
 let url:URL;
 try{url=new URL(next,"https://servonas.invalid");}catch{return false;}
 const token=url.searchParams.get("token");
 if(url.origin!=="https://servonas.invalid"||url.pathname!=="/invite/accept"||!token||token.length>256)return false;
 const admin=adminOverride===undefined?getSupabaseAdmin():adminOverride;
 if(!admin)return false;
 const {data,error}=await admin.from("business_invitations")
  .select("email,expires_at,accepted_at,revoked_at").eq("token",token).maybeSingle();
 return !error&&Boolean(data&&data.email.toLowerCase()===email.trim().toLowerCase()&&
  !data.accepted_at&&!data.revoked_at&&Date.parse(data.expires_at)>Date.now());
}
